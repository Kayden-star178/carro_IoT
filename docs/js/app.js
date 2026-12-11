// Armazón de la aplicación. Primero ACCESO (inicio de sesión y «Mis vehículos»); con la unidad
// elegida crea los servicios COMPARTIDOS (API con sesión, una sola conexión WSS con ticket, salud,
// conectividad, actividad) y las vistas CONTROL, MONITOREO y DEMO.
import { CONFIG } from "./config.js";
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
import { PantallaAcceso, olvidarVehiculo, pedirListaDeVehiculos } from "./ui/pantalla-acceso.js";
import { VistaControl } from "./vistas/vista-control.js";
import { VistaMonitoreo } from "./vistas/vista-monitoreo.js";
import { VistaDemos } from "./vistas/vista-demos.js";
import { $ } from "./utils/dom.js";

const sesion = new SesionStore("iot.sesion");
let saliendo = false;

/** Sesión vencida, revocada o cerrada: vuelve al inicio de sesión. */
function terminarSesion() {
  if (saliendo) return;
  saliendo = true;
  sesion.borrar();
  olvidarVehiculo();
  location.reload();
}

const http = new HttpClient({
  baseUrl: CONFIG.API_BASE_URL,
  timeoutMs: CONFIG.HTTP_TIMEOUT_MS,
  obtenerToken: () => sesion.token,
  alNoAutorizado: terminarSesion,
});

class App {
  constructor(idVehiculo) {
    const usuario = sesion.obtener().usuario;
    this.usuario = usuario;
    // Interfaz que esperan las vistas: «¿hay credencial para operar?»
    this.auth = { obtener: () => sesion.token, get tieneClave() { return Boolean(sesion.token); } };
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
      alSesionTerminada: terminarSesion,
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
    this.demos = new VistaDemos($("#vista-demos"), { api: this.api, rol: usuario.rol });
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
    this.salud.on("estado", (e) => {
      this.panel.setSalud(e);
      if (e.cambio && e.api !== "comprobando") {
        this.actividad.agregar(`Servidor AWS: ${e.api.replace("_", " ")} · RDS: ${e.rds.replace("_", " ")}.`,
          e.api === "disponible" ? "ok" : "error");
      }
    });

    this.control.comandos.on("estado", (e) => this.ultimo.registrarEnvioLocal(e.codigo, e.estado));
    this.demos.on("cambio", () => this.control.recargarDemos());

    this.navegacion = new Navegacion({
      vistas: { control: $("#vista-control"), monitoreo: $("#vista-monitoreo"), demos: $("#vista-demos") },
      enlaces: document.querySelectorAll(".nav-vistas [data-vista]"),
      titulos: { control: "Control IoT", monitoreo: "Monitoreo IoT", demos: "DEMO · Control IoT" },
      inicial: "control",
    });
    this.navegacion.on("cambio", ({ nombre }) => this.#alCambiarVista(nombre));

    this.socket.conectar();
    this.salud.iniciar();
    this.#alCambiarVista(this.navegacion.actual);
    await this.control.iniciar();
  }

  #encabezado() {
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

  #sinAcceso(mensaje) {
    this.actividad.agregar(`${mensaje} Volviendo a «Mis vehículos»…`, "error");
    setTimeout(() => {
      pedirListaDeVehiculos();
      location.reload();
    }, 2500);
  }

  #alCambiarVista(nombre) {
    if (nombre === "monitoreo") this.monitoreo.activar();
    else this.monitoreo.desactivar();
    if (nombre === "demos") this.demos.activar();
  }

  #verificarContenidoMixto() {
    const inseguro = CONFIG.API_BASE_URL.startsWith("http:") || CONFIG.WS_BASE_URL.startsWith("ws:");
    if (location.protocol === "https:" && inseguro) {
      this.actividad.agregar("Configuración insegura: una página HTTPS no puede usar http:// ni ws:// (contenido mixto).", "error");
    }
  }
}

async function arrancar() {
  const acceso = new PantallaAcceso($("#acceso"), { http, sesion });
  const idVehiculo = await acceso.obtenerVehiculo();
  await new App(idVehiculo).iniciar();
}

arrancar().catch((error) => console.error("No se pudo iniciar la aplicación", error));
