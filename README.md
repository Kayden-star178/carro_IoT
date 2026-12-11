# Plataforma Vehículo IoT — Prácticas 2.5 a 4.3

> **Estado final (Práctica 4.3):** plataforma con cuentas y roles (Administrador, Usuario,
> Invitado), autorización por unidad en REST y WebSocket, administración web, DEMO privadas,
> sesiones de invitado de 5 minutos y ESP8266 con clave propia. Resumen de entrega y evidencias:
> **[ENTREGA_4.3.md](ENTREGA_4.3.md)**.
>
> | Tema | Documento |
> |---|---|
> | Diagnóstico, riesgos y plan por etapas | [ADMINISTRACION_PLAN.md](ADMINISTRACION_PLAN.md) |
> | Migraciones de RDS (respaldo, orden, reversión) | [sql/migraciones/APLICAR_EN_RDS.md](sql/migraciones/APLICAR_EN_RDS.md) |
> | Sesiones, roles y permisos por unidad | [SEGURIDAD.md](SEGURIDAD.md) |
> | Pantalla de Administración | [ADMINISTRACION_WEB.md](ADMINISTRACION_WEB.md) |
> | Mis vehículos y editor de DEMO | [MIS_VEHICULOS.md](MIS_VEHICULOS.md) |
> | Invitados (5 min) | [INVITADOS.md](INVITADOS.md) |
> | Firmware con clave propia | [FIRMWARE_CLAVE.md](FIRMWARE_CLAVE.md) |
>
> Las secciones siguientes documentan las prácticas 2.5 a 3.1. Donde mencionan la clave compartida
> `X-API-Key`, esa forma de acceso quedó **reemplazada** por el inicio de sesión: solo funciona si se
> activa temporalmente `MODO_LEGADO=1`.

# API Vehículo IoT — Práctica 2.5 (local) y Examen 2.6 (AWS EC2 + HTTPS/WSS)

API local en **Python + FastAPI**, organizada con **programación orientada a objetos**, que
opera el esquema `vehiculo_iot` alojado en **Amazon RDS** exclusivamente mediante sus
**21 Stored Procedures**. Incluye servicios **GET/POST**, monitoreo y ejecución de **DEMO por
WebSocket**, y documentación en **Swagger UI**.

| | Local (2.5) | Público en EC2 (2.6) |
|---|---|---|
| API | `http://localhost:8000` | `https://<tu-dominio>` |
| Swagger UI | `http://localhost:8000/docs` | `https://<tu-dominio>/docs` |
| WebSocket | `ws://localhost:8000/ws/vehiculos/{id}` | `wss://<tu-dominio>/ws/vehiculos/{id}` |

El despliegue en AWS está en la sección [Despliegue en Amazon EC2](#despliegue-en-amazon-ec2-examen-26).

**Aplicación web (GitHub Pages):** `https://kayden-star178.github.io/carro_IoT/` — código en `docs/`.
Vista Control (`#control`): [CONTROL_WEB.md](CONTROL_WEB.md) · Vista Monitoreo (`#monitoreo`): [MONITOREO_WEB.md](MONITOREO_WEB.md).

---

## Reglas de negocio implementadas

| Flujo | Qué hace | Historial |
|---|---|---|
| **Movimiento individual** | `POST /vehiculos/{id}/movimientos` → valida vehículo activo y comando activo **del mismo vehículo** → `sp_actualizar_estado` + `sp_registrar_historial` en **una transacción** → COMMIT → evento WebSocket | ✅ Sí |
| **DEMO** | `POST /vehiculos/{id}/demos/{id_demo}/iniciar` → `sp_obtener_movimientos_demo` → N eventos WebSocket ordenados y temporizados → `sp_actualizar_estado` en cada movimiento | ❌ **Nunca** |

- `GET /vehiculos/{id}/historial` devuelve **como máximo 10** movimientos individuales, del más reciente al más antiguo. El historial completo se conserva en RDS.
- El campo `conectado` **no** se supone verdadero por recibir una petición HTTP. Desde la práctica 4.3 lo define el propio ESP8266: es verdadero mientras mantiene su WebSocket autenticado con la clave de su unidad.
- Solo puede haber **una DEMO por vehículo** a la vez (409). Mientras corre, los movimientos individuales se rechazan (409).
- La DEMO puede **cancelarse** en cualquier momento; la espera en curso se interrumpe de inmediato.
- Al terminar, cancelarse o fallar, la DEMO emite `detener` y, si existe un comando llamado `DETENER` en el catálogo, lo deja como último estado (finalización segura).
- Enviar un mensaje no equivale a ejecución física confirmada: el servidor sabe si el ESP8266 está **conectado**, pero el firmware no confirma cada orden ejecutada.

---

## Arquitectura

```
app/
├── main.py                     # FastAPI, Swagger, manejo de errores, registro de routers
├── core/
│   ├── config.py               # Configuracion: variables de entorno (.env)
│   ├── database.py             # BaseDatos + SesionBD: conexión RDS, transacciones, CALL con parámetros enlazados
│   ├── security.py             # AutorizadorApiKey: X-API-Key, roles operador/admin
│   ├── exceptions.py           # Excepciones de negocio → códigos HTTP
│   └── contenedor.py           # Crea y conecta todas las clases (inyección de dependencias)
├── repositories/               # Acceso a datos: 1 método = 1 Stored Procedure
│   ├── vehiculo_repository.py
│   ├── comando_repository.py
│   ├── estado_repository.py
│   ├── historial_repository.py
│   └── demo_repository.py      # DemoRepository + MovimientoDemoRepository
├── services/                   # Reglas de negocio
│   ├── validador.py            # Existencia y pertenencia (vehículo, comando, DEMO, movimiento)
│   ├── vehiculo_service.py
│   ├── comando_service.py
│   ├── estado_service.py       # Movimiento individual (transacción) y estado
│   ├── historial_service.py    # Límite de 10
│   ├── demo_service.py         # CRUD de DEMO y movimientos, preparación
│   └── demo_executor.py        # Ejecución asíncrona, concurrencia y cancelación
├── websocket/
│   ├── websocket_manager.py    # Clientes agrupados por vehículo
│   └── eventos.py              # Formato de los mensajes JSON
├── models/                     # Modelos Pydantic de entrada/salida con validaciones
└── routers/                    # Endpoints HTTP y WebSocket (sin lógica de persistencia)
```

Capas: **router → service → repository → Stored Procedure → Amazon RDS**.
Los accesos a RDS dentro de rutas asíncronas se ejecutan con `asyncio.to_thread` para no
bloquear el event loop ni las conexiones WebSocket.

---

## Instalación y ejecución local (Windows / PowerShell)

```powershell
cd websocket_iot
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
copy .env.example .env      # edita .env con tu endpoint de RDS y tus claves
uvicorn app.main:app --reload --host 127.0.0.1 --port 8000
```

Abre `http://localhost:8000/docs`, pulsa **Authorize** y escribe tu `API_KEY_OPERADOR`
(o `API_KEY_ADMIN` para eliminar).

Comprobación rápida: `GET http://localhost:8000/salud` → `{"api":"ok","rds":"ok"}`.

### Amazon RDS

- Reutiliza la instancia y la base `vehiculo_iot` de la práctica 2.4.
- Security Group: regla de entrada **MySQL/Aurora TCP 3306** con origen **My IP**.
- Usuario con privilegios mínimos (la API solo ejecuta procedimientos):

```sql
CREATE USER 'api_iot'@'%' IDENTIFIED BY 'una_contrasena_segura';
GRANT EXECUTE ON vehiculo_iot.* TO 'api_iot'@'%';
FLUSH PRIVILEGES;
```

> Los procedimientos se ejecutan con los permisos de su DEFINER, por eso `EXECUTE` basta.

### Variables de entorno

Ver `.env.example`. El archivo `.env` está en `.gitignore` y **no** debe publicarse.

| Variable | Uso |
|---|---|
| `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER`, `DB_PASSWORD` | Conexión a RDS |
| `DB_SSL_CA` | (Opcional) certificado de AWS para TLS |
| `API_KEY_OPERADOR` | Crear, actualizar, movimientos, iniciar/cancelar DEMO |
| `API_KEY_ADMIN` | Todo lo anterior + eliminar |
| `URL_PUBLICA` | URL que la API anuncia (Swagger, WebSocket). Local `http://localhost:8000`; EC2 `https://<tu-dominio>` |

---

## Endpoints HTTP y Stored Procedures

GET consulta; POST escribe, actualiza, elimina o ejecuta acciones.
🔑 = requiere `X-API-Key` de operador · 🛡️ = requiere clave de admin.

| Método | Ruta | Stored Procedures |
|---|---|---|
| GET | `/vehiculos` | `sp_obtener_vehiculos` |
| GET | `/vehiculos/{id}` | `sp_obtener_vehiculo` |
| GET | `/vehiculos/{id}/resumen` | `sp_obtener_vehiculo`, `sp_obtener_comandos_vehiculo`, `sp_obtener_estado`, `sp_obtener_demos` |
| POST 🔑 | `/vehiculos` | `sp_crear_vehiculo` |
| POST 🔑 | `/vehiculos/{id}/actualizar` | `sp_actualizar_vehiculo` |
| POST 🛡️ | `/vehiculos/{id}/eliminar` | `sp_eliminar_vehiculo` |
| GET | `/vehiculos/{id}/comandos` | `sp_obtener_comandos_vehiculo` |
| POST 🔑 | `/vehiculos/{id}/comandos` | `sp_crear_comando` |
| POST 🔑 | `/vehiculos/{id}/comandos/{id_comando}/actualizar` | `sp_actualizar_comando` |
| POST 🛡️ | `/vehiculos/{id}/comandos/{id_comando}/eliminar` | `sp_eliminar_comando` |
| GET | `/vehiculos/{id}/estado` | `sp_obtener_estado` |
| POST 🔑 | `/vehiculos/{id}/movimientos` | `sp_actualizar_estado` + `sp_registrar_historial` (transacción) |
| POST 🔑 | `/vehiculos/{id}/estado/conexion` | `sp_actualizar_estado` |
| GET | `/vehiculos/{id}/historial` | `sp_obtener_historial` (máx. 10) |
| GET | `/vehiculos/{id}/demos` | `sp_obtener_demos` |
| GET | `/vehiculos/{id}/demos/ejecucion` | — (estado en memoria) |
| POST 🔑 | `/vehiculos/{id}/demos` | `sp_crear_demo` |
| POST 🔑 | `/vehiculos/{id}/demos/{id_demo}/actualizar` | `sp_actualizar_demo` |
| POST 🛡️ | `/vehiculos/{id}/demos/{id_demo}/eliminar` | `sp_eliminar_demo` |
| POST 🔑 | `/vehiculos/{id}/demos/{id_demo}/iniciar` | `sp_obtener_movimientos_demo`, `sp_actualizar_estado` |
| POST 🔑 | `/vehiculos/{id}/demos/cancelar` | `sp_actualizar_estado` |
| GET | `/vehiculos/{id}/demos/{id_demo}/movimientos` | `sp_obtener_movimientos_demo` |
| POST 🔑 | `/vehiculos/{id}/demos/{id_demo}/movimientos` | `sp_agregar_movimiento_demo` |
| POST 🔑 | `/vehiculos/{id}/demos/{id_demo}/movimientos/{id_mov}/actualizar` | `sp_actualizar_movimiento_demo` |
| POST 🛡️ | `/vehiculos/{id}/demos/{id_demo}/movimientos/{id_mov}/eliminar` | `sp_eliminar_movimiento_demo` |

### Códigos de respuesta

| Código | Cuándo |
|---|---|
| 200 | Consulta, actualización, eliminación o cancelación correcta |
| 201 | Recurso creado o movimiento individual registrado |
| 202 | DEMO aceptada; se ejecuta en segundo plano |
| 400 | Solicitud inválida |
| 401 | Falta `X-API-Key` |
| 403 | API key inválida o sin rol suficiente |
| 404 | Vehículo, comando, DEMO o movimiento inexistente |
| 409 | DEMO ya en ejecución, recurso inactivo, nombre/código/orden duplicado, registro en uso |
| 422 | Datos inválidos o comando que no pertenece al vehículo |
| 500 | Error interno (sin exponer detalles) |
| 503 | Amazon RDS no disponible |

Formato de error:

```json
{ "error": "no_encontrado", "mensaje": "El vehículo 99 no existe.", "status": 404 }
```

---

## WebSocket

Swagger UI no documenta WebSocket de forma nativa; este es su contrato.

**URL:** `ws://localhost:8000/ws/vehiculos/{id_vehiculo}`

- Al conectar se consulta RDS y se envía `estado_actual`.
- Cada cliente recibe **solo** eventos del vehículo que monitorea.
- Admite varios clientes por vehículo. Un cliente que se cae se retira sin afectar a los demás.
- Si el vehículo no existe: mensaje `error` y cierre con código **4404**. Si RDS no responde: cierre **4503**.

**Mensajes que acepta del cliente:** `ping` (o `{"accion":"ping"}`) → `pong`;
`{"accion":"estado"}` → `estado_actual`. Los movimientos se envían por HTTP POST, no por WebSocket.

### Formato común

```json
{
  "tipo": "demo_movimiento",
  "id_vehiculo": 1,
  "comando": "AVANZAR",
  "codigo": 1,
  "marca_temporal": "2026-12-10T23:41:07.512+00:00",
  "datos": { }
}
```

### Eventos

| `tipo` | Cuándo | Contenido de `datos` |
|---|---|---|
| `estado_actual` | Al conectar o al pedir `{"accion":"estado"}` | `registrado`, `conectado`, `fecha_actualizacion`, `demo` |
| `movimiento_individual` | Tras el COMMIT de `POST /movimientos` | `id_comando`, `origen` |
| `conexion_actualizada` | `POST /estado/conexion` | `conectado` |
| `demo_inicio` | Inicio de la DEMO | `id_demo`, `nombre`, `total_movimientos`, `duracion_estimada_ms` |
| `demo_movimiento` | Uno por cada uno de los N movimientos | `id_demo`, `indice`, `total`, `orden`, `duracion_ms`, `pausa_ms` |
| `demo_fin` | Terminó normalmente | `id_demo`, `nombre`, `movimientos_emitidos` |
| `demo_cancelada` | Cancelada por `POST /demos/cancelar` o apagado del servidor | `id_demo`, `movimientos_emitidos`, `total` |
| `demo_error` | Falla de datos, RDS o envío | `id_demo`, `mensaje`, `movimiento` |
| `detener` | Siempre al final de una DEMO (fin, cancelación o error) | `id_demo`, `motivo` |
| `error` | Vehículo inexistente, acción no reconocida | `mensaje` |
| `pong` | Respuesta a `ping` | — |

Secuencia de una DEMO: `demo_inicio` → N × `demo_movimiento` → `demo_fin` | `demo_cancelada` | `demo_error` → `detener`.

Tras cada `demo_movimiento` el servidor espera `duracion_ms` y después `pausa_ms` antes del siguiente.

---

## Pruebas funcionales con Thunder Client

Solo se entregan **tres** pruebas. En Thunder Client agrega el encabezado
`X-API-Key: <tu API_KEY_OPERADOR>` en las peticiones POST.

### Prueba 1 — POST movimiento individual

```
POST http://localhost:8000/vehiculos/1/movimientos
Content-Type: application/json
X-API-Key: <operador>

{ "codigo": 1, "origen": "THUNDER_CLIENT" }
```

Respuesta esperada **201** con `historial_registrado: true` y el estado nuevo. Verificación en RDS:

```sql
CALL sp_obtener_estado(1);
CALL sp_obtener_historial(1);   -- el primer registro es el movimiento recién enviado
```

### Prueba 2 — GET últimos diez movimientos

```
GET http://localhost:8000/vehiculos/1/historial
```

Comprobación del límite: compara `total_devuelto` (≤ 10) con el total real en RDS
(`CALL sp_obtener_historial(1);` devuelve todas las filas). Si hay menos de diez, la API devuelve solo los disponibles.

### Prueba 3 — WebSocket: DEMO sin historial

1. `CALL sp_obtener_historial(1);` y anota cuántas filas hay (o haz el GET de la prueba 2).
2. En Thunder Client abre una pestaña **WebSocket** a `ws://localhost:8000/ws/vehiculos/1` y conéctate (llega `estado_actual`).
3. En otra pestaña: `POST http://localhost:8000/vehiculos/1/demos/1/iniciar` con `X-API-Key` → **202**.
4. En la pestaña WebSocket llegan `demo_inicio`, los N `demo_movimiento` en orden (con `duracion_ms` y `pausa_ms`), `demo_fin` y `detener`.
5. Repite el paso 1: el número de filas del historial **no cambia**.

---

## Despliegue en Amazon EC2 (examen 2.6)

### Arquitectura

```
Thunder Client / Swagger (Internet)
        │  HTTPS 443  ·  WSS 443
        ▼
┌──────────────── Amazon EC2 (Ubuntu 24.04) ────────────────┐
│  Caddy  ── certificado Let's Encrypt automático            │
│    │  reverse_proxy (HTTP + WebSocket Upgrade)             │
│    ▼                                                       │
│  uvicorn 127.0.0.1:8000 (systemd: vehiculo-iot, 1 worker)  │
│    FastAPI → servicios → repositorios → CALL sp_*          │
└───────────────────────────┬────────────────────────────────┘
                            │ MySQL 3306 (TLS) — solo desde el Security Group de EC2
                            ▼
                Amazon RDS for MySQL · vehiculo_iot (6 tablas, 21 SP)
```

| Archivo | Función |
|---|---|
| `deploy/vehiculo-iot.service` | Servicio systemd: la API sigue activa al cerrar VS Code o SSH y arranca sola al reiniciar la instancia |
| `deploy/Caddyfile` | Proxy HTTPS/WSS con certificado automático |
| `deploy/instalar_ec2.sh` | Instala dependencias, crea el entorno virtual y activa ambos servicios |
| `deploy/instalar_windows.ps1` | Lo mismo en **Windows Server**: Python, entorno virtual, Caddy como servicio de Windows, Firewall y tarea programada |
| `deploy/iniciar_api.ps1` | Mantiene uvicorn en ejecución en Windows (lo reinicia si se detiene) |
| `deploy/actualizar_windows.ps1` | `git pull` + reinicio de la API en Windows |

### 1. Security Groups

**EC2** (entrada):

| Tipo | Puerto | Origen |
|---|---|---|
| SSH | 22 | My IP |
| HTTP | 80 | 0.0.0.0/0 (Let's Encrypt lo necesita para emitir el certificado) |
| HTTPS | 443 | 0.0.0.0/0 |

El puerto 8000 **no** se abre: uvicorn solo escucha en 127.0.0.1.

**RDS** (entrada): MySQL/Aurora 3306 con origen **el Security Group de la instancia EC2**
(`sg-…`), no `0.0.0.0/0`. La regla "My IP" puede quedarse para administrar con Workbench.
Crea la instancia EC2 en la **misma VPC** que RDS.

### 2. Instancia, IP fija y dominio

1. Lanza una instancia **Ubuntu Server 24.04 LTS** (t2.micro o t3.micro) con el Security Group anterior.
2. Asóciale una **Elastic IP** para que la dirección no cambie al detenerla.
3. Crea un subdominio gratuito en [duckdns.org](https://www.duckdns.org) (por ejemplo `carro-iot.duckdns.org`) y apúntalo a la Elastic IP.

### 3. Instalación

Conéctate por **EC2 Instance Connect** (consola de AWS) o por SSH (`ssh -i llave.pem ubuntu@<elastic-ip>`):

```bash
git clone https://github.com/<usuario>/<repositorio>.git
cd <repositorio>
cp .env.example .env
nano .env        # RDS, claves, URL_PUBLICA=https://<tu-dominio>, DB_SSL_CA=/home/ubuntu/rds-global-bundle.pem
bash deploy/instalar_ec2.sh <tu-dominio>
```

Al terminar muestra la URL de Swagger y la de WebSocket. Comprueba desde tu computadora
`https://<tu-dominio>/salud` → `{"api":"ok","rds":"ok"}`.

### 3-bis. Instalación en Windows Server (alternativa a Ubuntu)

Security Group de EC2: **RDP 3389** solo desde My IP (en lugar de SSH 22), **80** y **443** desde 0.0.0.0/0.
Conéctate por Escritorio remoto y abre **PowerShell como Administrador**:

```powershell
# 1. Git
$ProgressPreference = "SilentlyContinue"
Invoke-WebRequest -UseBasicParsing "https://github.com/git-for-windows/git/releases/download/v2.47.1.windows.1/Git-2.47.1-64-bit.exe" -OutFile "$env:TEMP\git.exe"
Start-Process "$env:TEMP\git.exe" -ArgumentList "/VERYSILENT","/NORESTART" -Wait
$env:Path += ";C:\Program Files\Git\cmd"

# 2. Código desde GitHub
cd C:\
git clone https://github.com/<usuario>/<repositorio>.git
cd <repositorio>
copy .env.example .env
notepad .env     # RDS, claves, URL_PUBLICA=https://<tu-dominio>, DB_SSL_CA=C:/<repositorio>/rds-global-bundle.pem

# 3. Instalación (Python, dependencias, Caddy, Firewall, tarea programada)
powershell -ExecutionPolicy Bypass -File deploy\instalar_windows.ps1 -Dominio <tu-dominio>
```

Qué deja configurado:

| Componente | Cómo queda |
|---|---|
| API | Tarea programada **VehiculoIoT-API** (cuenta SYSTEM, al iniciar Windows); `iniciar_api.ps1` reinicia uvicorn si se detiene |
| HTTPS/WSS | Servicio de Windows **caddy** (`C:\caddy`), inicio automático, certificado Let's Encrypt |
| Firewall | Reglas de entrada TCP 80 y 443 |
| Registro | `logs\api.log` (uvicorn) y `logs\reinicios.log` |

La API sigue activa al cerrar el Escritorio remoto y arranca sola si se reinicia la instancia.

| Acción (Windows) | Comando |
|---|---|
| Estado | `Get-ScheduledTask VehiculoIoT-API` · `Get-Service caddy` |
| Registro | `Get-Content logs\api.log -Tail 40 -Wait` |
| Actualizar desde GitHub | `powershell -ExecutionPolicy Bypass -File deploy\actualizar_windows.ps1` |

Para verificar tablas y procedimientos desde Windows Server usa MySQL Workbench instalado en la instancia,
o el endpoint `GET https://<tu-dominio>/salud`.

### 4. Verificar RDS desde EC2 (tablas y procedimientos)

```bash
sudo apt-get install -y mysql-client
mysql -h <endpoint-rds> -u <usuario-admin> -p --ssl-ca=$HOME/rds-global-bundle.pem vehiculo_iot \
  -e "SHOW TABLES; SELECT COUNT(*) AS procedimientos FROM information_schema.routines WHERE routine_schema='vehiculo_iot';"
```

Debe listar las 6 tablas y `procedimientos = 21`.

### 5. Operación

| Acción | Comando |
|---|---|
| Estado del servicio | `sudo systemctl status vehiculo-iot` |
| Registro en vivo | `sudo journalctl -u vehiculo-iot -f` |
| Actualizar desde GitHub | `git pull && sudo systemctl restart vehiculo-iot` |
| Estado de Caddy / certificado | `sudo systemctl status caddy` · `sudo journalctl -u caddy -n 50` |

La API sigue activa al cerrar la sesión SSH o VS Code. Si reinicias la instancia, ambos servicios arrancan solos.

### 6. Escenarios del examen con Thunder Client (públicos)

Usa `https://<tu-dominio>` y `wss://<tu-dominio>`; nunca `localhost`.

1. **POST + notificación WSS:** abre **dos** pestañas WebSocket a `wss://<tu-dominio>/ws/vehiculos/1` (cada una recibe `estado_actual`). Envía `POST https://<tu-dominio>/vehiculos/1/movimientos` con `{"codigo": 1, "origen": "THUNDER_CLIENT"}` y `X-API-Key`. Ambas pestañas reciben `movimiento_individual`. Comprueba con `GET /vehiculos/1/estado` y `GET /vehiculos/1/historial`.
2. **GET historial:** `GET https://<tu-dominio>/vehiculos/1/historial` → máximo 10, del más reciente al más antiguo.
3. **WSS + DEMO:** con el WebSocket abierto, `POST https://<tu-dominio>/vehiculos/1/demos/1/iniciar`. Llegan `demo_inicio`, N × `demo_movimiento` (con `duracion_ms` y `pausa_ms`), `demo_fin` y `detener`. El historial no cambia; `GET /vehiculos/1/estado` muestra el último comando.

**Reconexión:** si un cliente WSS se desconecta y se vuelve a conectar, recibe de nuevo `estado_actual` desde RDS y sigue recibiendo eventos.

---

## Firmware ESP8266 de la excavadora (examen 3.1)

> **Práctica 4.3, etapa 8:** el firmware ahora se identifica con la clave de su unidad
> (`X-Device-Key`), que se carga desde el portal de WiFiManager (comando `K`). Ver
> [`FIRMWARE_CLAVE.md`](FIRMWARE_CLAVE.md).

`firmware/excavadora_wss/excavadora_wss.ino` — un solo programa con WiFiManager, cliente WSS,
procesamiento JSON y control de 2×74HC595 en cascada que accionan los PC817 del control remoto.

```
Swagger (HTTPS /docs) → POST → FastAPI (EC2) ↔ RDS → evento WSS → ESP8266 → 74HC595 → PC817 → botón del control
```

### Preparación

1. Ejecuta `sql/datos_excavadora.sql` en Workbench (usuario administrador). Crea la excavadora,
   su catálogo y una DEMO, y muestra `id_vehiculo` e `id_demo`.
2. En el sketch ajusta `VEHICULO_ID` con ese `id_vehiculo` (y `WS_HOST` si cambia el dominio).
3. Arduino IDE: placa **Adafruit Feather HUZZAH ESP8266**; bibliotecas **WiFiManager** (tzapu),
   **WebSockets** (Markus Sattler) y **ArduinoJson** 7.

### Correspondencia comando → salida → botón

| Código | Comando | 74HC595 | Botón del control | Tipo |
|---|---|---|---|---|
| 0 | DETENER | — | — | Libera todo |
| 1 | ADELANTE | bit 10 (B·QC) | A Forward | Mantener |
| 2 | ATRAS | bit 11 (B·QD) | B Backwards | Mantener |
| 3 | GIRAR_IZQUIERDA | bit 7 (A·QH) | G Crawler turn left | Mantener |
| 4 | GIRAR_DERECHA | bit 4 (A·QE) | H Crawler turn right | Mantener |
| 7 | SUBIR_BRAZO | bit 6 (A·QG) | E Unload | Mantener |
| 8 | BAJAR_BRAZO | bit 5 (A·QF) | F Excavate | Mantener |
| 9 | LUZ | bit 0 (A·QA) | J Light on/off | Pulso 150 ms |
| 10 | ACTIVAR_SONIDO | bit 3 (A·QD) | K Music on/off | Pulso (solo si está apagada) |
| 11 | DESACTIVAR_SONIDO | bit 3 (A·QD) | K Music on/off | Pulso (solo si está encendida) |
| 13 | GIRAR_CABINA_IZQUIERDA | bit 12 (B·QE) | C Turntable turn left | Mantener |
| 14 | GIRAR_CABINA_DERECHA | bit 9 (B·QB) | D Turntable turn right | Mantener |
| 15 | VELOCIDAD | bit 1 (A·QB) | I Speed switch | Pulso 150 ms |

No disponibles en este modelo (declarar al docente): MOVER_IZQUIERDA / MOVER_DERECHA (sin
traslación lateral) y CONTROL REMOTO (sin interfaz electrónica segura para el botón M).

"Mantener" dura 1000 ms en un movimiento individual (el POST no trae duración) y `duracion_ms`
en un paso de DEMO; nunca más de 5000 ms.

### Tratamiento de eventos WSS

| `tipo` | Acción del firmware |
|---|---|
| `estado_actual` | Solo informa; **nunca** se ejecuta (llega al conectar o reconectar) |
| `movimiento_individual` | Ejecuta `codigo` 1000 ms |
| `demo_inicio` | Salidas en reposo |
| `demo_movimiento` | Ejecuta `codigo` durante `datos.duracion_ms`; la pausa la marca el servidor |
| `demo_fin`, `demo_cancelada`, `demo_error`, `detener` | Libera todas las salidas |
| otro `id_vehiculo`, código desconocido, mensaje repetido | Se ignora |

Un mensaje repetido se reconoce por `tipo + marca_temporal + datos.indice`: una retransmisión no
se ejecuta dos veces, pero un POST nuevo del mismo comando sí (marca temporal distinta).

### Seguridad

- Al arrancar, las salidas se ponen en 0 antes de iniciar Serial y Wi-Fi.
- Una sola salida activa a la vez: antes de cada orden nueva se libera la anterior (40 ms de pausa).
- Toda pulsación tiene un límite de tiempo; al vencer se libera sola.
- Pérdida de Wi-Fi o WSS, error, cancelación o restablecimiento → salidas en 0. Al reconectar
  espera una orden nueva.
- Paro inmediato: `POST /vehiculos/{id}/movimientos` con `{"codigo": 0}`, `POST /vehiculos/{id}/demos/cancelar`
  durante una DEMO, `0` en el Monitor Serie o el interruptor del vehículo.

### Wi-Fi (WiFiManager)

- Sin contraseñas en el firmware. Si no hay red guardada, abre el portal **Excavadora-IoT**:
  conéctate desde el teléfono y elige la red de 2.4 GHz.
- Restablecer: `R`/`r` en el Monitor Serie, o GPIO5 a GND durante 5 s.
- Monitor Serie (115200): chip, MAC, red, IP, RSSI, estado WSS y las etiquetas
  `[RECIBIDO]`, `[ACTIVANDO]`, `[LIBERADO]`, `[IGNORADO]`, `[ERROR]`. `s` muestra el estado.

### Notas eléctricas

- **Niveles lógicos:** el ESP8266 entrega 3.3 V. Alimenta los 74HC595 a **3.3 V** (funcionan
  de 2 a 6 V); a 5 V un 74HC595 puede no reconocer 3.3 V como nivel alto (usa 74HCT595 si deben ir a 5 V).
- **PC817:** resistencia en serie con el LED de cada optoacoplador; con 3.3 V, 330 Ω ≈ 6 mA
  (dentro del límite por salida del 74HC595 y del total del chip).
- **Aislamiento:** el lado del transistor de cada PC817 va solo a los contactos del botón del control;
  ninguna tierra ni alimentación del control se une al ESP8266. Ningún motor se alimenta desde GPIO.
- **Arranque sin pulsos:** para que los 595 no muestren valores aleatorios al energizarse, conecta
  OE a VCC con 10 kΩ y a un GPIO libre, y pon ese pin en `PIN_OE`; MR va a VCC.

---

## Seguridad

- Credenciales solo en variables de entorno (`.env`, excluido por `.gitignore`).
- Todos los Stored Procedures se llaman con **parámetros enlazados** (`CALL sp(%s, …)`); el nombre del procedimiento sale de una lista blanca interna.
- Las operaciones de control y escritura exigen `X-API-Key`; las de eliminación, la clave de admin. Las claves se comparan en tiempo constante.
- Los errores no exponen host, usuario ni mensajes del driver.
- En EC2: RDS solo acepta conexiones del Security Group de la instancia; la conexión MySQL usa TLS (`DB_SSL_CA`); uvicorn no se expone (solo Caddy en 443); `.env` con permisos 600.
