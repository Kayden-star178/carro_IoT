/*
  Excavadora IoT - Examen 3.1 + Practica 4.3 (etapa 8: clave propia del dispositivo)
  ESP8266 (Feather HUZZAH) + WiFiManager + WebSocket seguro (WSS) + 2x74HC595 + PC817

  Flujo: App web / Swagger (HTTPS) -> FastAPI en EC2 -> evento WSS -> este firmware -> 74HC595 -> PC817 -> boton del control

  Practica 4.3: el ESP8266 se identifica con la CLAVE DE SU UNIDAD (X-Device-Key: dev_...).
    - La clave la genera el Administrador en la web (Administracion > Unidades > Generar clave ESP).
    - Se escribe en el portal de WiFiManager junto con el ID de la unidad. NUNCA va en este codigo
      ni en GitHub: se guarda en la memoria flash del ESP8266 (LittleFS, /config.json).
    - El servidor marca la unidad como "conectada" mientras este WebSocket esta abierto.

  Bibliotecas (Arduino IDE > Administrar bibliotecas):
    - WiFiManager   (tzapu)            >= 2.0.17
    - WebSockets    (Markus Sattler)   >= 2.4
    - ArduinoJson   (Benoit Blanchon)  >= 7.0
  Placa: "Adafruit Feather HUZZAH ESP8266" (paquete esp8266 by ESP8266 Community)

  Serial (115200): R/r = borrar Wi-Fi y abrir portal | K/k = abrir portal para cambiar ID/clave
                   0 = paro inmediato | s = estado
  Boton de restablecimiento: GPIO5 a GND durante 5 s = borrar Wi-Fi y abrir portal
*/

#include <ESP8266WiFi.h>
#include <LittleFS.h>
#include <WiFiManager.h>
#include <WebSocketsClient.h>
#include <ArduinoJson.h>

// ===================== CONFIGURACION =====================
const char*    WS_HOST        = "carro-iot-ketzenia.duckdns.org";  // dominio publico (sin https://)
const uint16_t WS_PORT        = 443;                                // WSS
const int      VEHICULO_ID_DEFECTO = 2;   // solo si el portal aun no guardo uno (EXC-0002 en RDS)
const char*    PORTAL_NOMBRE  = "Excavadora-IoT";                   // red del portal WiFiManager
const uint16_t PORTAL_TIMEOUT_S = 180;                              // si nadie configura, reinicia

// Pines GPIO de la Feather HUZZAH (mismos del sketch del 74HC595)
const uint8_t PIN_DATA   = 13;   // DS del 595 A
const uint8_t PIN_CLOCK  = 14;   // SHCP de ambos 595
const uint8_t PIN_LATCH  = 12;   // STCP de ambos 595
const int8_t  PIN_OE     = -1;   // OE de ambos 595 (opcional). -1 si OE esta fijo a GND.
const uint8_t PIN_RESET  = 5;    // boton a GND para borrar Wi-Fi (5 s)

// Tiempos (ms)
const uint32_t DURACION_INDIVIDUAL_MS = 1000;  // movimiento individual (el POST no trae duracion)
const uint32_t PULSO_BOTON_MS         = 150;   // pulsacion corta: luz, musica, velocidad
const uint32_t MAX_ACTIVACION_MS      = 5000;  // RN10: limite absoluto de cualquier pulsacion
const uint32_t TIEMPO_MUERTO_MS       = 40;    // RN09: pausa entre liberar una orden y activar otra
const uint32_t RESET_PULSADO_MS       = 5000;
const uint32_t REINTENTO_WSS_MS       = 3000;   // reconexion normal
const uint32_t REINTENTO_RECHAZO_MS   = 30000;  // si el servidor rechaza la clave, no insistir cada 3 s
// =========================================================

#define BIT(n) ((uint16_t)1u << (n))

String claveEnmascarada();   // definida mas abajo (configuracion en flash)
void   abrirPortalConfig();

enum TipoAccion : uint8_t { MANTENER, PULSO, PARO };

struct Accion {
  int         codigo;     // codigo del catalogo en RDS
  const char* nombre;
  uint16_t    mascara;    // salida del 74HC595 (bit 0-7 chip A, 8-15 chip B)
  TipoAccion  tipo;
};

// RN05: relacion inequivoca codigo -> salida -> PC817 -> boton del control (manual del modelo)
const Accion ACCIONES[] = {
  {  0, "DETENER",                0,       PARO     },
  {  1, "ADELANTE",               BIT(10), MANTENER },  // A Forward
  {  2, "ATRAS",                  BIT(11), MANTENER },  // B Backwards
  {  3, "GIRAR_IZQUIERDA",        BIT(7),  MANTENER },  // G Crawler turn left
  {  4, "GIRAR_DERECHA",          BIT(4),  MANTENER },  // H Crawler turn right
  {  7, "SUBIR_BRAZO",            BIT(6),  MANTENER },  // E Unload
  {  8, "BAJAR_BRAZO",            BIT(5),  MANTENER },  // F Excavate
  {  9, "LUZ",                    BIT(0),  PULSO    },  // J Light on/off
  { 10, "ACTIVAR_SONIDO",         BIT(3),  PULSO    },  // K Music on/off
  { 11, "DESACTIVAR_SONIDO",      BIT(3),  PULSO    },  // K Music on/off
  { 13, "GIRAR_CABINA_IZQUIERDA", BIT(12), MANTENER },  // C Turntable turn left
  { 14, "GIRAR_CABINA_DERECHA",   BIT(9),  MANTENER },  // D Turntable turn right
  { 15, "VELOCIDAD",              BIT(1),  PULSO    },  // I Speed switch
};
const size_t TOTAL_ACCIONES = sizeof(ACCIONES) / sizeof(ACCIONES[0]);

WebSocketsClient webSocket;
WiFiManager      wm;
char             wsRuta[40];

// Configuracion guardada en flash (portal WiFiManager -> /config.json)
const char* ARCHIVO_CONFIG = "/config.json";
int  vehiculoId = VEHICULO_ID_DEFECTO;
char claveDispositivo[64] = "";      // dev_ + 43 caracteres
char cabeceras[96] = "";             // "X-Device-Key: dev_..."
bool configNueva = false;

uint16_t    mascaraActiva   = 0;
uint32_t    liberarEn       = 0;
const char* nombreActivo    = "";
bool        musicaEncendida = false;   // el juguete arranca con la musica apagada
bool        wssConectado    = false;
bool        wifiConectado   = false;
uint32_t    resetDesde      = 0;

// RN07: claves de los ultimos eventos ejecutados (descarta retransmisiones)
const uint8_t TOTAL_CLAVES = 12;
String  clavesRecientes[TOTAL_CLAVES];
uint8_t indiceClave = 0;

// ---------------------------------------------------------------------------
// 74HC595
// ---------------------------------------------------------------------------
void escribirSalidas(uint16_t valor) {
  digitalWrite(PIN_LATCH, LOW);
  shiftOut(PIN_DATA, PIN_CLOCK, MSBFIRST, valor >> 8);    // byte alto -> chip B (el mas lejano)
  shiftOut(PIN_DATA, PIN_CLOCK, MSBFIRST, valor & 0xFF);  // byte bajo -> chip A
  digitalWrite(PIN_LATCH, HIGH);
}

// RN11: paro seguro; se llama ante DETENER, cancelacion, error o perdida de conexion.
void todoApagado(const char* motivo) {
  escribirSalidas(0);
  if (mascaraActiva != 0) {
    Serial.printf("[LIBERADO] %s por %s\n", nombreActivo, motivo);
  } else {
    Serial.printf("[SEGURO]   salidas inactivas (%s)\n", motivo);
  }
  mascaraActiva = 0;
  nombreActivo  = "";
}

const Accion* buscarAccion(int codigo) {
  for (size_t i = 0; i < TOTAL_ACCIONES; i++) {
    if (ACCIONES[i].codigo == codigo) return &ACCIONES[i];
  }
  return nullptr;
}

void ejecutar(int codigo, uint32_t duracionMs, const char* origen) {
  const Accion* a = buscarAccion(codigo);
  if (a == nullptr) {                                       // RN06
    Serial.printf("[IGNORADO] codigo %d desconocido (%s)\n", codigo, origen);
    return;
  }
  if (a->tipo == PARO) {
    todoApagado("DETENER");
    return;
  }
  // La musica es un solo boton (toggle): solo se pulsa si cambia el estado pedido.
  if (codigo == 10 && musicaEncendida) { Serial.println("[INFO]     la musica ya esta activa"); return; }
  if (codigo == 11 && !musicaEncendida) { Serial.println("[INFO]     la musica ya esta desactivada"); return; }

  // RN08/RN09: una sola salida activa; se libera la anterior antes de la nueva.
  if (mascaraActiva != 0) {
    todoApagado("cambio de orden");
    delay(TIEMPO_MUERTO_MS);
  }

  uint32_t ms = (a->tipo == PULSO) ? PULSO_BOTON_MS
                                   : (duracionMs > 0 ? duracionMs : DURACION_INDIVIDUAL_MS);
  if (ms > MAX_ACTIVACION_MS) ms = MAX_ACTIVACION_MS;      // RN10

  escribirSalidas(a->mascara);
  mascaraActiva = a->mascara;
  nombreActivo  = a->nombre;
  liberarEn     = millis() + ms;
  if (codigo == 10) musicaEncendida = true;
  if (codigo == 11) musicaEncendida = false;

  Serial.printf("[ACTIVANDO] %s (codigo %d) %lu ms, origen %s\n",
                a->nombre, codigo, (unsigned long)ms, origen);
}

void revisarLiberacion() {
  if (mascaraActiva != 0 && (int32_t)(millis() - liberarEn) >= 0) {
    Serial.printf("[LIBERADO] %s (fin de pulsacion)\n", nombreActivo);
    escribirSalidas(0);
    mascaraActiva = 0;
    nombreActivo  = "";
  }
}

// ---------------------------------------------------------------------------
// Eventos WSS (contrato del README: tipo, id_vehiculo, comando, codigo, marca_temporal, datos)
// ---------------------------------------------------------------------------
bool yaProcesado(const String& clave) {
  for (uint8_t i = 0; i < TOTAL_CLAVES; i++) {
    if (clavesRecientes[i] == clave) return true;
  }
  clavesRecientes[indiceClave] = clave;
  indiceClave = (indiceClave + 1) % TOTAL_CLAVES;
  return false;
}

void procesarMensaje(const uint8_t* payload, size_t length) {
  JsonDocument doc;
  DeserializationError err = deserializeJson(doc, payload, length);
  if (err) {
    Serial.printf("[ERROR]    JSON invalido: %s\n", err.c_str());
    return;
  }

  const char* tipo   = doc["tipo"] | "";
  int         idv    = doc["id_vehiculo"] | -1;
  int         codigo = doc["codigo"] | -1;
  const char* nombre = doc["comando"] | "-";
  const char* marca  = doc["marca_temporal"] | "";

  if (idv != vehiculoId) {                                  // RN06
    Serial.printf("[IGNORADO] evento %s para vehiculo %d\n", tipo, idv);
    return;
  }

  Serial.printf("[RECIBIDO] %s comando=%s codigo=%d %s\n", tipo, nombre, codigo, marca);

  if (strcmp(tipo, "estado_actual") == 0) {
    // RN07/RN15: el ultimo estado es informativo; nunca se ejecuta como orden.
    Serial.println("[INFO]     ultimo estado registrado (no se ejecuta)");
    return;
  }

  if (strcmp(tipo, "movimiento_individual") == 0 || strcmp(tipo, "demo_movimiento") == 0) {
    // Cada POST genera un evento con marca_temporal propia: una orden nueva igual SI se ejecuta,
    // una retransmision del mismo mensaje NO (RN07, 18.1, 18.2).
    String clave = String(tipo) + "|" + marca + "|" + (int)(doc["datos"]["indice"] | 0);
    if (yaProcesado(clave)) {
      Serial.println("[IGNORADO] mensaje duplicado");
      return;
    }
    if (strcmp(tipo, "demo_movimiento") == 0) {
      uint32_t duracion = doc["datos"]["duracion_ms"] | 0;
      int indice = doc["datos"]["indice"] | 0;
      int total  = doc["datos"]["total"] | 0;
      Serial.printf("[DEMO]     paso %d/%d duracion=%lu ms pausa=%d ms\n", indice, total,
                    (unsigned long)duracion, (int)(doc["datos"]["pausa_ms"] | 0));
      ejecutar(codigo, duracion, "DEMO");
    } else {
      ejecutar(codigo, 0, doc["datos"]["origen"] | "API");
    }
    return;
  }

  if (strcmp(tipo, "demo_inicio") == 0) {
    Serial.printf("[DEMO]     inicio: %s, %d pasos\n",
                  (const char*)(doc["datos"]["nombre"] | ""), (int)(doc["datos"]["total_movimientos"] | 0));
    todoApagado("inicio de DEMO");
    return;
  }

  if (strcmp(tipo, "demo_fin") == 0 || strcmp(tipo, "demo_cancelada") == 0 ||
      strcmp(tipo, "demo_error") == 0 || strcmp(tipo, "detener") == 0) {
    todoApagado(tipo);
    return;
  }

  if (strcmp(tipo, "conexion_actualizada") == 0 || strcmp(tipo, "pong") == 0) return;

  if (strcmp(tipo, "sesion_invitado") == 0) {
    Serial.printf("[INFO]     sesion de invitado %s\n", (bool)(doc["datos"]["activa"] | false) ? "iniciada" : "terminada");
    return;
  }

  if (strcmp(tipo, "error") == 0 || strcmp(tipo, "acceso_finalizado") == 0) {
    int cierre = doc["datos"]["codigo_cierre"] | 0;
    Serial.printf("[ERROR]    servidor: %s\n", (const char*)(doc["datos"]["mensaje"] | ""));
    if (cierre == 4401 || cierre == 4403) {
      // Clave ausente, equivocada o regenerada: no tiene caso reintentar cada 3 s.
      todoApagado("acceso rechazado");
      Serial.println("[CLAVE]    el servidor rechazo la clave de este dispositivo.");
      Serial.println("[CLAVE]    Genera la clave en Administracion > Unidades y cargala con el comando K.");
      webSocket.setReconnectInterval(REINTENTO_RECHAZO_MS);
    }
    return;
  }

  Serial.printf("[IGNORADO] tipo de evento desconocido: %s\n", tipo);
}

void eventoWebSocket(WStype_t tipo, uint8_t* payload, size_t length) {
  switch (tipo) {
    case WStype_CONNECTED:
      wssConectado = true;
      webSocket.setReconnectInterval(REINTENTO_WSS_MS);
      todoApagado("WSS conectado");                         // espera una orden nueva (RN15)
      Serial.printf("[WSS]      CONECTADO a wss://%s%s\n", WS_HOST, wsRuta);
      break;
    case WStype_DISCONNECTED:
      if (wssConectado) Serial.println("[WSS]      DESCONECTADO; reintentando...");
      wssConectado = false;
      todoApagado("WSS desconectado");                      // RN11
      break;
    case WStype_TEXT:
      procesarMensaje(payload, length);
      break;
    case WStype_ERROR:
      Serial.println("[ERROR]    comunicacion WSS");
      todoApagado("error WSS");
      break;
    default:
      break;
  }
}

// ---------------------------------------------------------------------------
// Wi-Fi
// ---------------------------------------------------------------------------
void mostrarDatosConexion() {
  Serial.println("------------------------------------------------");
  Serial.printf("Dispositivo : ESP8266 chip %06X  MAC %s\n", ESP.getChipId(), WiFi.macAddress().c_str());
  Serial.printf("Vehiculo    : %d\n", vehiculoId);
  Serial.printf("Clave       : %s\n", claveEnmascarada().c_str());
  Serial.printf("Wi-Fi       : %s  (%s)\n", WiFi.SSID().c_str(),
                WiFi.status() == WL_CONNECTED ? "conectado" : "sin conexion");
  Serial.printf("IP          : %s   RSSI %d dBm\n", WiFi.localIP().toString().c_str(), WiFi.RSSI());
  Serial.printf("WSS         : wss://%s%s  (%s)\n", WS_HOST, wsRuta, wssConectado ? "conectado" : "desconectado");
  Serial.printf("Salida      : %s\n", mascaraActiva ? nombreActivo : "ninguna (seguro)");
  Serial.println("------------------------------------------------");
}

// ---------------------------------------------------------------------------
// Configuracion en flash: ID de la unidad y clave del dispositivo
// ---------------------------------------------------------------------------
String claveEnmascarada() {
  size_t n = strlen(claveDispositivo);
  if (n == 0) return "(sin clave: solo funciona con MODO_LEGADO=1 en el servidor)";
  if (n < 12) return "(clave con formato invalido)";
  // Nunca se imprime completa: solo el prefijo y los ultimos 4 caracteres.
  return String(claveDispositivo).substring(0, 6) + "..." + String(claveDispositivo + n - 4);
}

void cargarConfig() {
  if (!LittleFS.begin()) {
    Serial.println("[CONFIG]   no se pudo montar LittleFS; se usan valores por defecto");
    return;
  }
  File f = LittleFS.open(ARCHIVO_CONFIG, "r");
  if (!f) {
    Serial.println("[CONFIG]   sin configuracion guardada (abre el portal para escribir la clave)");
    return;
  }
  JsonDocument d;
  if (deserializeJson(d, f) == DeserializationError::Ok) {
    vehiculoId = d["vehiculo"] | VEHICULO_ID_DEFECTO;
    strlcpy(claveDispositivo, d["clave"] | "", sizeof(claveDispositivo));
  }
  f.close();
}

void guardarConfig() {
  JsonDocument d;
  d["vehiculo"] = vehiculoId;
  d["clave"] = claveDispositivo;
  File f = LittleFS.open(ARCHIVO_CONFIG, "w");
  if (!f) {
    Serial.println("[CONFIG]   no se pudo guardar /config.json");
    return;
  }
  serializeJson(d, f);
  f.close();
  Serial.printf("[CONFIG]   guardado: unidad %d, clave %s\n", vehiculoId, claveEnmascarada().c_str());
}

void alGuardarParametros() { configNueva = true; }

// Campos del portal. La clave NO se precarga (el portal es una red abierta): vacio = conservar la actual.
char textoVehiculo[8];
WiFiManagerParameter pAyuda("<p>Unidad y clave del dispositivo (Administracion &gt; Unidades).</p>");
WiFiManagerParameter pVehiculo("vehiculo", "ID de la unidad (id_vehiculo)", "", 6);
WiFiManagerParameter pClave("clave", "Clave del dispositivo dev_... (vacio = conservar)", "", 63);

void aplicarParametros() {
  if (!configNueva) return;
  configNueva = false;
  int id = atoi(pVehiculo.getValue());
  if (id > 0) vehiculoId = id;
  const char* clave = pClave.getValue();
  if (strlen(clave) > 0) {
    if (strncmp(clave, "dev_", 4) == 0 && strlen(clave) >= 20) {
      strlcpy(claveDispositivo, clave, sizeof(claveDispositivo));
    } else {
      Serial.println("[CONFIG]   clave ignorada: debe empezar con dev_ (copiala completa desde Administracion)");
    }
  }
  guardarConfig();
}

void prepararPortal() {
  snprintf(textoVehiculo, sizeof(textoVehiculo), "%d", vehiculoId);
  pVehiculo.setValue(textoVehiculo, 6);
  wm.addParameter(&pAyuda);
  wm.addParameter(&pVehiculo);
  wm.addParameter(&pClave);
  wm.setSaveParamsCallback(alGuardarParametros);
  wm.setSaveConfigCallback(alGuardarParametros);
}

void abrirPortalConfig() {
  todoApagado("portal de configuracion");
  webSocket.disconnect();
  Serial.printf("[CONFIG]   portal abierto: conecta el telefono a \"%s\" y escribe la clave\n", PORTAL_NOMBRE);
  wm.setConfigPortalTimeout(PORTAL_TIMEOUT_S);
  wm.startConfigPortal(PORTAL_NOMBRE);
  configNueva = true;          // el portal se cerro: aplicar lo que se haya escrito
  aplicarParametros();
  delay(300);
  ESP.restart();               // reconectar con la configuracion nueva
}

void restablecerWifi(const char* origen) {
  todoApagado("restablecimiento Wi-Fi");                    // 8.3
  Serial.printf("[WIFI]     borrando credenciales (%s) y reiniciando al portal %s\n", origen, PORTAL_NOMBRE);
  webSocket.disconnect();
  wm.resetSettings();
  delay(500);
  ESP.restart();
}

void alEntrarPortal(WiFiManager*) {
  escribirSalidas(0);
  Serial.printf("[WIFI]     portal de configuracion activo: conecta el telefono a la red \"%s\"\n", PORTAL_NOMBRE);
}

void revisarWifi() {
  bool ahora = WiFi.status() == WL_CONNECTED;
  if (ahora != wifiConectado) {
    wifiConectado = ahora;
    if (ahora) {
      Serial.printf("[WIFI]     reconectado a %s, IP %s\n", WiFi.SSID().c_str(), WiFi.localIP().toString().c_str());
    } else {
      Serial.println("[WIFI]     conexion perdida; reintentando con la red guardada...");
      todoApagado("Wi-Fi perdido");                         // 7.3
    }
  }
}

void revisarBotonReset() {
  if (digitalRead(PIN_RESET) == LOW) {
    if (resetDesde == 0) {
      resetDesde = millis();
      Serial.println("[WIFI]     boton de restablecimiento presionado (mantener 5 s)");
    } else if (millis() - resetDesde >= RESET_PULSADO_MS) {
      restablecerWifi("GPIO5");
    }
  } else {
    resetDesde = 0;
  }
}

void revisarSerial() {
  while (Serial.available() > 0) {
    char c = Serial.read();
    if (c == 'R' || c == 'r') restablecerWifi("Monitor Serie");
    else if (c == 'K' || c == 'k') abrirPortalConfig();
    else if (c == '0') todoApagado("paro desde Monitor Serie");
    else if (c == 's' || c == 'S') mostrarDatosConexion();
  }
}

// ---------------------------------------------------------------------------
void setup() {
  // 4.3: lo primero es dejar las salidas inactivas, antes de Serial y Wi-Fi.
  if (PIN_OE >= 0) { pinMode(PIN_OE, OUTPUT); digitalWrite(PIN_OE, HIGH); }  // salidas en alta impedancia
  pinMode(PIN_DATA, OUTPUT);
  pinMode(PIN_CLOCK, OUTPUT);
  pinMode(PIN_LATCH, OUTPUT);
  escribirSalidas(0);
  if (PIN_OE >= 0) digitalWrite(PIN_OE, LOW);                                 // habilitar ya en 0
  pinMode(PIN_RESET, INPUT_PULLUP);

  Serial.begin(115200);
  delay(200);
  Serial.println("\n\n=== Excavadora IoT: ESP8266 + WiFiManager + WSS + 74HC595 ===");
  cargarConfig();
  prepararPortal();

  // Wi-Fi sin contrasenas en el firmware: WiFiManager guarda las credenciales en flash.
  WiFi.mode(WIFI_STA);
  WiFi.setAutoReconnect(true);
  WiFi.persistent(true);
  wm.setAPCallback(alEntrarPortal);
  wm.setConfigPortalTimeout(PORTAL_TIMEOUT_S);
  wm.setConnectTimeout(20);
  Serial.println("[WIFI]     conectando con la red guardada...");
  if (!wm.autoConnect(PORTAL_NOMBRE)) {
    Serial.println("[WIFI]     sin configuracion; reiniciando");
    escribirSalidas(0);
    delay(1000);
    ESP.restart();
  }
  wifiConectado = true;
  aplicarParametros();         // si el portal se uso ahora, guardar ID y clave en flash

  // WSS hacia FastAPI en EC2 (TLS sobre el puerto 443) con la clave de ESTA unidad.
  snprintf(wsRuta, sizeof(wsRuta), "/ws/vehiculos/%d", vehiculoId);
  if (strlen(claveDispositivo) > 0) {
    snprintf(cabeceras, sizeof(cabeceras), "X-Device-Key: %s", claveDispositivo);
    webSocket.setExtraHeaders(cabeceras);
  } else {
    Serial.println("[CLAVE]    sin clave de dispositivo: el servidor la exigira al desactivar MODO_LEGADO.");
    Serial.println("[CLAVE]    Escribe K en el Monitor Serie para abrir el portal y cargarla.");
  }
  webSocket.beginSSL(WS_HOST, WS_PORT, wsRuta);
  webSocket.onEvent(eventoWebSocket);
  webSocket.setReconnectInterval(REINTENTO_WSS_MS);
  webSocket.enableHeartbeat(15000, 3000, 2);   // detecta una conexion muerta en ~20 s

  mostrarDatosConexion();
}

void loop() {
  webSocket.loop();
  revisarLiberacion();
  revisarWifi();
  revisarBotonReset();
  revisarSerial();
}
