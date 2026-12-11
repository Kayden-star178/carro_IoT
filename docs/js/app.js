// Armazón de la aplicación. Primero ACCESO (inicio de sesión y «Mis vehículos», o catálogo de
// INVITADO); con la unidad elegida crea los servicios COMPARTIDOS (API con sesión, una sola conexión
// WSS con ticket, salud, conectividad, actividad) y las vistas CONTROL, MONITOREO y DEMO.
// Modo invitado: 5 minutos, sin DEMO ni VELOCIDAD, con cuenta regresiva en el encabezado.
import { CONFIG, ENDPOINTS } from "./config.js";
import { HttpClient } from "./api/http-client.js";
import { VehiculoApi } from "./api/vehiculo-api.js";
import { SesionStore } from "./domain/sesion-store.js";
import { HealthMonitor } from "./domain/health-monitor.js";
import { UltimoMovimiento } from "./domain/ultimo-movimiento.js";
import { HistorialService } from "./domain/historial-service.js";
import { SocketClient, ESTADO_WS } from "./ws/socket-client.js";
import { PanelConectividad } from "./ui/panel-conectividad.js";
import { Actividad } from "./ui/actividad.js";
import { Navegacion } from "./ui/navegacion.js";
import { PantallaAcceso, dejarAviso, olvidarVehiculo, pedirListaDeVehiculos } from "./ui/pantalla-acceso.js";
import { RelojInvitado } from "./ui/reloj-invitado.js";
import { VistaControl } from "./vistas/vista-control.js";
import { VistaMonitoreo } from "./vistas/vista-monitoreo.js";
import { VistaDemos } from "./vistas/vista-demos.js";
import { VistaGemelo } from "./vistas/vista-gemelo.js";
import { $ } from "./utils/dom.js";

const sesion = new SesionStore("iot.sesion");
const invitado = new SesionStore("iot.invitado");
let saliendo = false;

/** Sesión vencida, revocada o cerrada: vuelve al inicio de sesión. */
function terminarSesion() {
  if (saliendo) return;
  saliendo = true;
  sesion.borrar();
  olvidarVehiculo();
  location.reload();
}

/** Fin de la prueba de invitado: vuelve al catálogo con un mensaje. */
function terminarInvitado(mensaje) {
  if (saliendo) return;
  saliendo = true;
  invitado.borrar();
  dejarAviso(mensaje);
  history.replaceState(null, "", `${location.pathname}${location.search}#invitado`);
  location.reload();
}

const http = new HttpClient({
  baseUrl: CONFIG.API_BASE_URL,
  timeoutMs: CONFIG.HTTP_TIMEOUT_MS,
  obtenerToken: () => sesion.token ?? invitado.token,
  alNoAutorizado: () => (invitado.token ? terminarInvitado("Tu sesión de invitado terminó.") : terminarSesion()),
});

class App {
  constructor({ tipo, idVehiculo }) {
    this.esInvitado = tipo === "invitado";
    const usuario = this.esInvitado ? { nombre: "Invitado", rol: "INVITADO" } : sesion.obtener().usuario;
    this.usuario = usuario;
    // Interfaz que esperan las vistas: «¿hay credencial para operar?»
    const credencial = () => (this.esInvitado ? invitado.token : sesion.token);
    this.auth = { obtener: credencial, get tieneClave() { return Boolean(credencial()); } };
    this.api = new VehiculoApi(http, idVehiculo, CONFIG.ORIGEN);
    this.socket = new SocketClient({
      url: "",
      obtenerUrl: () => this.api.urlWebSocket(),   // ticket nuevo de un solo uso en cada (re)conexión
      idVehiculo,
      pingMs: CONFIG.WS_PING_MS,
      reintentoMinMs: CONFIG.WS_REINTENTO_MIN_MS,
      reintentoMaxMs: CONFIG.WS_REINTENTO_MAX_MS,
    });
    this.salud = new HealthMonitor(this.api, CONFIG.SALUD_INTERVALO_MS);
    this.panel = new PanelConectividad($("#conectividad"));
    this.actividad = new Actividad($("#zona-actividad"), {
      boton: $("#btn-actividad"),
      fondo: $("#fondo-actividad"),
      cerrar: $("#btn-cerrar-actividad"),
    });

    this.control = new VistaControl({
      api: this.api, auth: this.auth, socket: this.socket, actividad: this.actividad,
      alSesionTerminada: this.esInvitado ? () => terminarInvitado("Tu sesión de invitado terminó.") : terminarSesion,
      sinDemo: this.esInvitado,
      codigosPermitidos: this.esInvitado ? new Set(invitado.obtener()?.codigos ?? []) : null,
    });
    this.ultimo = new UltimoMovimiento(CONFIG.TOLERANCIA_PERSISTENCIA_MS);
    this.historial = new HistorialService(this.api, {
      idVehiculo,
      maxFilas: CONFIG.HISTORIAL_MAX_FILAS,
      esperaMs: CONFIG.HISTORIAL_ESPERA_MS,
    });
    this.monitoreo = new VistaMonitoreo($("#vista-monitoreo"), {
      api: this.api, socket: this.socket, ultimo: this.ultimo, historial: this.historial, actividad: this.actividad,
    });
    this.demos = this.esInvitado ? null : new VistaDemos($("#vista-demos"), { api: this.api, rol: usuario.rol });
    // Gemelo digital: usa el MISMO servicio de comandos de Control (reglas de envío compartidas).
    this.gemelo = new VistaGemelo({
      api: this.api, auth: this.auth, socket: this.socket, comandos: this.control.comandos, actividad: this.actividad,
      catalogo: () => this.control.catalogo,
    });
  }

  async iniciar() {
    this.#verificarContenidoMixto();
    this.#encabezado();

    this.socket.on("estado", (e) => {
      this.panel.setWebSocket(e);
      if (e.estado === ESTADO_WS.EN_LINEA) this.actividad.agregar("WebSocket en línea.", "ok");
    });
    this.socket.on("error", (mensaje) => this.actividad.agregar(mensaje, "error"));
    this.socket.on("sin_acceso", (mensaje) => this.#sinAcceso(mensaje));
    // Vehículo físico: el servidor lo marca conectado mientras el ESP8266 mantiene su WebSocket (clave propia).
    this.socket.on("evento", (e) => {
      if ((e.tipo === "estado_actual" || e.tipo === "conexion_actualizada") && typeof e.datos.conectado === "boolean") {
        this.#mostrarFisico(e.datos.conectado);
      }
    });
    this.salud.on("estado", (e) => {
      this.panel.setSalud(e);
      if (e.cambio && e.api !== "comprobando") {
        this.actividad.agregar(`Servidor AWS: ${e.api.replace("_", " ")} · RDS: ${e.rds.replace("_", " ")}.`,
          e.api === "disponible" ? "ok" : "error");
      }
    });

    this.control.comandos.on("estado", (e) => this.ultimo.registrarEnvioLocal(e.codigo, e.estado));
    this.demos?.on("cambio", () => this.control.recargarDemos());

    const vistas = { control: $("#vista-control"), monitoreo: $("#vista-monitoreo"), gemelo: $("#vista-gemelo") };
    if (this.demos) vistas.demos = $("#vista-demos");
    else document.querySelector('.nav-vistas [data-vista="demos"]').hidden = true;
    this.navegacion = new Navegacion({
      vistas,
      enlaces: document.querySelectorAll(".nav-vistas [data-vista]"),
      titulos: { control: "Control IoT", monitoreo: "Monitoreo IoT", demos: "DEMO · Control IoT", gemelo: "Gemelo · Control IoT" },
      inicial: "control",
    });
    this.navegacion.on("cambio", ({ nombre }) => this.#alCambiarVista(nombre));

    this.socket.conectar();
    this.salud.iniciar();
    this.#alCambiarVista(this.navegacion.actual);
    await this.control.iniciar();
    await this.gemelo.iniciar();
  }

  #encabezado() {
    if (this.esInvitado) {
      this.#modoInvitado();
      return;
    }
    $("#usuario-actual").textContent = `${this.usuario.nombre} · ${this.usuario.rol === "ADMIN" ? "Administrador" : "Comprador"}`;
    $("#btn-admin").hidden = this.usuario.rol !== "ADMIN";
    $("#btn-vehiculos").addEventListener("click", () => {
      pedirListaDeVehiculos();
      location.reload();
    });
    $("#btn-salir").addEventListener("click", async () => {
      this.socket.desconectar();
      await http.post("/auth/logout", undefined, { autenticado: true }).catch(() => {});
      terminarSesion();
    });
  }

  #mostrarFisico(conectado) {
    const el = $("#estado-fisico");
    el.hidden = false;
    el.dataset.estado = conectado ? "ok" : "mal";
    el.textContent = conectado ? "Vehículo en línea" : "Vehículo sin conexión";
    el.title = conectado
      ? "El ESP8266 de esta unidad está conectado al servidor con su clave."
      : "El ESP8266 no está conectado: las órdenes se registran pero no se ejecutan físicamente.";
  }

  #modoInvitado() {
    document.body.dataset.rol = "invitado";
    $("#usuario-actual").textContent = "Invitado";
    $("#btn-admin").hidden = true;
    $("#btn-vehiculos").hidden = true;
    const terminar = $("#btn-salir");
    terminar.title = "Terminar mi prueba";
    terminar.querySelector(".visually-hidden").textContent = "Terminar mi prueba";
    terminar.addEventListener("click", async () => {
      this.socket.desconectar();
      await http.post(ENDPOINTS.finalizarInvitado(), undefined, { autenticado: true }).catch(() => {});
      terminarInvitado("Terminaste tu prueba. ¡Gracias por probarla!");
    });

    this.reloj = new RelojInvitado($("#reloj-invitado"));
    this.reloj.on("ultimo_minuto", () => this.actividad.agregar("Te queda 1 minuto de prueba.", "info"));
    this.reloj.on("fin", () => terminarInvitado("Tu tiempo de prueba terminó. La unidad se detuvo."));
    // Hora de fin según el servidor (el reloj del dispositivo puede estar desfasado).
    http.get(ENDPOINTS.miSesionInvitado())
      .then(({ datos }) => this.reloj.iniciar(Number.isInteger(datos?.segundos_restantes) ? datos.segundos_restantes : 0))
      .catch(() => {});
    this.socket.on("evento", (e) => {
      if (e.tipo === "sesion_invitado" && e.datos?.activa === false) {
        terminarInvitado("Tu tiempo de prueba terminó. La unidad se detuvo.");
      }
    });
  }

  #sinAcceso(mensaje) {
    if (this.esInvitado) {
      terminarInvitado("Tu sesión de invitado terminó.");
      return;
    }
    this.actividad.agregar(`${mensaje} Volviendo a «Mis vehículos»…`, "error");
    setTimeout(() => {
      pedirListaDeVehiculos();
      location.reload();
    }, 2500);
  }

  #alCambiarVista(nombre) {
    if (nombre === "monitoreo") this.monitoreo.activar();
    else this.monitoreo.desactivar();
    if (nombre === "demos") this.demos?.activar();
    if (nombre === "gemelo") this.gemelo?.activar();
    else this.gemelo?.desactivar();
  }

  #verificarContenidoMixto() {
    const inseguro = CONFIG.API_BASE_URL.startsWith("http:") || CONFIG.WS_BASE_URL.startsWith("ws:");
    if (location.protocol === "https:" && inseguro) {
      this.actividad.agregar("Configuración insegura: una página HTTPS no puede usar http:// ni ws:// (contenido mixto).", "error");
    }
  }
}

async function arrancar() {
  const pantalla = new PantallaAcceso($("#acceso"), { http, sesion, invitado });
  const acceso = await pantalla.obtenerAcceso();
  await new App(acceso).iniciar();
}

arrancar().catch((error) => console.error("No se pudo iniciar la aplicación", error));
