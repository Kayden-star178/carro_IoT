// Armazón de la aplicación: crea los servicios COMPARTIDOS (API, clave, una sola conexión WSS,
// salud, panel de conectividad, actividad) y las dos vistas, CONTROL y MONITOREO.
import { CONFIG, ENDPOINTS } from "./config.js";
import { HttpClient } from "./api/http-client.js";
import { VehiculoApi } from "./api/vehiculo-api.js";
import { AuthStore } from "./domain/auth-store.js";
import { HealthMonitor } from "./domain/health-monitor.js";
import { UltimoMovimiento } from "./domain/ultimo-movimiento.js";
import { HistorialService } from "./domain/historial-service.js";
import { SocketClient, ESTADO_WS } from "./ws/socket-client.js";
import { PanelConectividad } from "./ui/panel-conectividad.js";
import { Actividad } from "./ui/actividad.js";
import { DialogoClave } from "./ui/dialogo-clave.js";
import { Navegacion } from "./ui/navegacion.js";
import { VistaControl } from "./vistas/vista-control.js";
import { VistaMonitoreo } from "./vistas/vista-monitoreo.js";
import { $ } from "./utils/dom.js";

class App {
  constructor() {
    this.auth = new AuthStore();
    const http = new HttpClient({
      baseUrl: CONFIG.API_BASE_URL,
      timeoutMs: CONFIG.HTTP_TIMEOUT_MS,
      obtenerClave: () => this.auth.obtener(),
    });
    this.api = new VehiculoApi(http, CONFIG.VEHICLE_ID, CONFIG.ORIGEN);
    this.socket = new SocketClient({
      url: `${CONFIG.WS_BASE_URL}${ENDPOINTS.websocket(CONFIG.VEHICLE_ID)}`,
      idVehiculo: CONFIG.VEHICLE_ID,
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
    this.dialogo = new DialogoClave($("#dlg-clave"));

    const compartidos = { api: this.api, auth: this.auth, socket: this.socket, actividad: this.actividad, dialogo: this.dialogo };
    this.control = new VistaControl(compartidos);

    this.ultimo = new UltimoMovimiento(CONFIG.TOLERANCIA_PERSISTENCIA_MS);
    this.historial = new HistorialService(this.api, {
      idVehiculo: CONFIG.VEHICLE_ID,
      maxFilas: CONFIG.HISTORIAL_MAX_FILAS,
      esperaMs: CONFIG.HISTORIAL_ESPERA_MS,
    });
    this.monitoreo = new VistaMonitoreo($("#vista-monitoreo"), {
      api: this.api, socket: this.socket, ultimo: this.ultimo, historial: this.historial, actividad: this.actividad,
    });
  }

  async iniciar() {
    this.#verificarContenidoMixto();

    // Conectividad compartida por ambas vistas
    this.socket.on("estado", (e) => {
      this.panel.setWebSocket(e);
      if (e.estado === ESTADO_WS.EN_LINEA) this.actividad.agregar("WebSocket en línea.", "ok");
    });
    this.socket.on("error", (mensaje) => this.actividad.agregar(mensaje, "error"));
    this.salud.on("estado", (e) => {
      this.panel.setSalud(e);
      if (e.cambio && e.api !== "comprobando") {
        this.actividad.agregar(`Servidor AWS: ${e.api.replace("_", " ")} · RDS: ${e.rds.replace("_", " ")}.`,
          e.api === "disponible" ? "ok" : "error");
      }
    });

    // Lo que envía CONTROL en esta pestaña permite a MONITOREO distinguir "solicitado / aceptado HTTP".
    this.control.comandos.on("estado", (e) => this.ultimo.registrarEnvioLocal(e.codigo, e.estado));

    // Navegación: MONITOREO consulta REST cada vez que se entra.
    this.navegacion = new Navegacion({
      vistas: { control: $("#vista-control"), monitoreo: $("#vista-monitoreo") },
      enlaces: document.querySelectorAll(".nav-vistas [data-vista]"),
      titulos: { control: "Control IoT · Excavadora", monitoreo: "Monitoreo IoT · Excavadora" },
      inicial: "control",
    });
    this.navegacion.on("cambio", ({ nombre }) => this.#alCambiarVista(nombre));

    this.socket.conectar();
    this.salud.iniciar();
    this.#alCambiarVista(this.navegacion.actual);
    await this.control.iniciar();
  }

  #alCambiarVista(nombre) {
    if (nombre === "monitoreo") this.monitoreo.activar();
    else this.monitoreo.desactivar();
  }

  #verificarContenidoMixto() {
    const inseguro = CONFIG.API_BASE_URL.startsWith("http:") || CONFIG.WS_BASE_URL.startsWith("ws:");
    if (location.protocol === "https:" && inseguro) {
      this.actividad.agregar("Configuración insegura: una página HTTPS no puede usar http:// ni ws:// (contenido mixto).", "error");
    }
  }
}

new App().iniciar().catch((error) => console.error("No se pudo iniciar la aplicación", error));
