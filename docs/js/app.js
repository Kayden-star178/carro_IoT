// Controlador de la aplicación: crea los módulos y conecta eventos. No contiene lógica de
// red ni de dibujo propia; solo coordina vista ↔ dominio ↔ API/WebSocket.
import { CONFIG, ENDPOINTS } from "./config.js";
import { HttpClient } from "./api/http-client.js";
import { VehiculoApi } from "./api/vehiculo-api.js";
import { AuthStore } from "./domain/auth-store.js";
import { Catalogo } from "./domain/catalogo.js";
import { CommandService, ESTADO_ENVIO } from "./domain/command-service.js";
import { DemoService } from "./domain/demo-service.js";
import { HealthMonitor } from "./domain/health-monitor.js";
import { SocketClient, ESTADO_WS } from "./ws/socket-client.js";
import { Joystick } from "./ui/joystick.js";
import { PanelConectividad } from "./ui/panel-conectividad.js";
import { BotonesComando } from "./ui/botones-comando.js";
import { VistaDemo } from "./ui/vista-demo.js";
import { Actividad } from "./ui/actividad.js";
import { DialogoClave } from "./ui/dialogo-clave.js";
import { $ } from "./utils/dom.js";

const REINTENTO_CARGA_MS = 10000;
const LLAVE_INTERRUPTORES = "control-iot.interruptores";

class AppControl {
  #catalogo = new Catalogo();
  #datosCargados = false;
  #repeticion = null;
  #joystickMoviendo = false;

  constructor() {
    this.auth = new AuthStore();
    const http = new HttpClient({
      baseUrl: CONFIG.API_BASE_URL,
      timeoutMs: CONFIG.HTTP_TIMEOUT_MS,
      obtenerClave: () => this.auth.obtener(),
    });
    this.api = new VehiculoApi(http, CONFIG.VEHICLE_ID, CONFIG.ORIGEN);
    this.demo = new DemoService(this.api);
    this.comandos = new CommandService({
      api: this.api,
      demoActiva: () => this.demo.enEjecucion,
      cancelarDemo: () => this.demo.cancelar(),
    });
    this.salud = new HealthMonitor(this.api, CONFIG.SALUD_INTERVALO_MS);
    this.socket = new SocketClient({
      url: `${CONFIG.WS_BASE_URL}${ENDPOINTS.websocket(CONFIG.VEHICLE_ID)}`,
      idVehiculo: CONFIG.VEHICLE_ID,
      pingMs: CONFIG.WS_PING_MS,
      reintentoMinMs: CONFIG.WS_REINTENTO_MIN_MS,
      reintentoMaxMs: CONFIG.WS_REINTENTO_MAX_MS,
    });

    this.panel = new PanelConectividad($("#conectividad"));
    this.joystick = new Joystick($("#joystick"), {
      zonaNeutra: CONFIG.JOYSTICK_ZONA_NEUTRA,
      histeresis: CONFIG.JOYSTICK_HISTERESIS,
    });
    this.botones = new BotonesComando($("#botones"));
    this.vistaDemo = new VistaDemo($("#zona-demo"), {
      alIniciar: (id) => this.#iniciarDemo(id),
      alCancelar: () => this.comandos.detener("demo"),
    });
    this.actividad = new Actividad($("#zona-actividad"), {
      boton: $("#btn-actividad"),
      fondo: $("#fondo-actividad"),
      cerrar: $("#btn-cerrar-actividad"),
    });
    this.dialogo = new DialogoClave($("#dlg-clave"));

    this.btnDetener = $("#btn-detener");
    this.btnClave = $("#btn-clave");
    this.avisoClave = $("#aviso-clave");
    this.estadoAccion = $("#estado-accion");
    this.nombreVehiculo = $("#nombre-vehiculo");
  }

  async iniciar() {
    this.#verificarContenidoMixto();
    this.#conectarEventos();
    this.#actualizarClaveUI();
    this.#actualizarHabilitacion();
    this.socket.conectar();
    this.salud.iniciar();
    await this.#cargarDatos();
  }

  // ------------------------------------------------------------------ carga
  async #cargarDatos() {
    try {
      const vehiculo = await this.api.vehiculo();
      if (!vehiculo) throw new Error("Respuesta de vehículo no válida.");
      this.nombreVehiculo.textContent = vehiculo.nombre;
      document.title = `Control · ${vehiculo.nombre}`;
      if (!vehiculo.activo) this.actividad.agregar("El vehículo está inactivo en la API: los movimientos serán rechazados.", "error");

      this.#catalogo = new Catalogo(await this.api.comandos());
      this.comandos.catalogo = this.#catalogo;
      this.joystick.setDireccionesDisponibles(this.#catalogo.direccionesDisponibles());
      this.botones.renderizar(this.#catalogo.interruptores(), this.#catalogo.secundarios(), {
        alPulsar: (codigo) => this.#enviarDesdeBoton(codigo),
        alAlternar: (clave) => this.#alternar(clave),
      });
      this.#restaurarInterruptores();
      if (!this.#catalogo.detener) this.actividad.agregar("El catálogo no tiene DETENER: el paro solo cancelará DEMO.", "error");

      this.vistaDemo.renderizarLista(await this.demo.cargar());
      await this.demo.sincronizar();

      this.#datosCargados = true;
      this.actividad.agregar("Catálogo de comandos cargado desde la API.", "ok");
    } catch (error) {
      this.#datosCargados = false;
      const motivo = error?.status === 404 ? `El vehículo ${CONFIG.VEHICLE_ID} no existe en la API.` : error.message;
      this.nombreVehiculo.textContent = "Vehículo no disponible";
      this.actividad.agregar(`No se pudieron cargar los datos: ${motivo} Reintento en ${REINTENTO_CARGA_MS / 1000} s.`, "error");
      setTimeout(() => this.#cargarDatos(), REINTENTO_CARGA_MS);
    } finally {
      this.#actualizarHabilitacion();
    }
  }

  // ------------------------------------------------------------------ eventos
  #conectarEventos() {
    // Conectividad
    this.socket.on("estado", (e) => {
      this.panel.setWebSocket(e);
      if (e.estado === ESTADO_WS.EN_LINEA) {
        this.actividad.agregar("WebSocket en línea.", "ok");
        if (this.#datosCargados) this.demo.sincronizar().catch(() => {});
      }
    });
    this.socket.on("error", (mensaje) => this.actividad.agregar(mensaje, "error"));
    this.socket.on("evento", (evento) => this.#alEventoWs(evento));
    this.salud.on("estado", (e) => {
      this.panel.setSalud(e);
      if (e.cambio && e.api !== "comprobando") {
        this.actividad.agregar(`Servidor AWS: ${e.api.replace("_", " ")} · RDS: ${e.rds.replace("_", " ")}.`, e.api === "disponible" ? "ok" : "error");
      }
    });

    // Joystick: un envío por cambio de dirección; al soltar, DETENER.
    this.joystick.on("direccion", (direccion) => this.#alDireccion(direccion));

    // DETENER (botón y tecla Escape) con prioridad absoluta.
    this.btnDetener.addEventListener("click", () => this.#detener("detener"));
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && !$("#dlg-clave").open) this.#detener("tecla Escape");
    });

    // Resultado de cada envío
    this.comandos.on("estado", (e) => this.#alEstadoEnvio(e));
    this.comandos.on("aviso", (texto) => this.actividad.agregar(texto, "info"));

    // DEMO
    this.demo.on("estado", (e) => {
      this.vistaDemo.mostrarEstado(e);
      this.#actualizarHabilitacion();
    });
    this.demo.on("operando", (ocupado) => this.vistaDemo.setOcupado(ocupado));

    // Clave de operador
    this.btnClave.addEventListener("click", () => this.#pedirClave());
    $("#btn-aviso-clave").addEventListener("click", () => this.#pedirClave());

    window.addEventListener("blur", () => {
      if (this.#joystickMoviendo) this.#alDireccion(null);
    });
  }

  #alDireccion(direccion) {
    clearInterval(this.#repeticion);
    this.#repeticion = null;
    if (direccion === null) {
      if (this.#joystickMoviendo) {
        this.#joystickMoviendo = false;
        this.#detener("joystick");
      }
      return;
    }
    const comando = this.#catalogo.paraDireccion(direccion);
    if (!comando) return;
    this.#joystickMoviendo = true;
    this.comandos.enviar(comando.codigo, "joystick");
    if (CONFIG.JOYSTICK_REPETIR_MS > 0) {
      this.#repeticion = setInterval(() => {
        if (!this.comandos.ocupado && this.joystick.direccion === direccion) {
          this.comandos.enviar(comando.codigo, "joystick-repeticion");
        }
      }, CONFIG.JOYSTICK_REPETIR_MS);
    }
  }

  #enviarDesdeBoton(codigo) {
    this.comandos.enviar(codigo, "boton");
  }

  /** Interruptor (luz/sonido): si está apagado envía el comando de encender; si no, el de apagar. */
  #alternar(clave) {
    const def = this.#catalogo.interruptores().find((i) => i.clave === clave);
    if (!def) return;
    const comando = this.botones.estaEncendido(clave) ? def.cmdApagar : def.cmdEncender;
    this.comandos.enviar(comando.codigo, `interruptor-${clave}`);
  }

  /** Aplica al interruptor el efecto de un comando confirmado (LUZ alterna; ACTIVAR/DESACTIVAR fijan). */
  #aplicarInterruptor(nombreComando) {
    const def = this.#catalogo.interruptorDe(nombreComando);
    if (!def) return;
    const encendido = def.encender === def.apagar
      ? !this.botones.estaEncendido(def.clave)
      : nombreComando === def.encender;
    this.botones.setInterruptor(def.clave, encendido);
    this.#guardarInterruptores();
  }

  #guardarInterruptores() {
    const estado = Object.fromEntries(this.#catalogo.interruptores().map((i) => [i.clave, this.botones.estaEncendido(i.clave)]));
    try {
      sessionStorage.setItem(LLAVE_INTERRUPTORES, JSON.stringify(estado));
    } catch {
      /* sin almacenamiento: se conserva solo en memoria */
    }
  }

  #restaurarInterruptores() {
    let estado = {};
    try {
      estado = JSON.parse(sessionStorage.getItem(LLAVE_INTERRUPTORES) ?? "{}") ?? {};
    } catch {
      estado = {};
    }
    for (const i of this.#catalogo.interruptores()) this.botones.setInterruptor(i.clave, estado[i.clave] === true);
  }

  #detener(fuente) {
    clearInterval(this.#repeticion);
    this.#repeticion = null;
    if (!this.auth.tieneClave) {
      this.actividad.agregar("Para DETENER se necesita la clave de operador.", "error");
      return;
    }
    this.comandos.detener(fuente);
  }

  async #iniciarDemo(idDemo) {
    try {
      const r = await this.demo.iniciar(idDemo);
      this.actividad.agregar(`DEMO «${r.nombre ?? idDemo}» aceptada (202): ${r.total} pasos, ~${Math.round(r.duracionMs / 1000)} s.`, "ok");
    } catch (error) {
      this.#manejarErrorApi(error, "No se pudo iniciar la DEMO");
    }
  }

  #alEstadoEnvio(e) {
    const interruptor = e.comando ? this.#catalogo.interruptorDe(e.comando) : null;
    if (interruptor) {
      this.botones.marcarInterruptor(interruptor.clave, e.estado);
      // Sin WebSocket no llegará el evento de confirmación: se aplica con la respuesta HTTP.
      if (e.estado === ESTADO_ENVIO.ACEPTADO && this.socket.estado !== ESTADO_WS.EN_LINEA) {
        this.#aplicarInterruptor(e.comando);
      }
    } else if (e.codigo !== null && e.codigo !== undefined) {
      this.botones.marcar(e.codigo, e.estado);
    }
    const nombre = e.comando ?? (e.codigo !== null ? `código ${e.codigo}` : "");
    const repeticion = e.fuente === "joystick-repeticion";

    switch (e.estado) {
      case ESTADO_ENVIO.ENVIANDO:
        this.#mostrarAccion(`${nombre} · enviando…`, "enviando");
        break;
      case ESTADO_ENVIO.EN_COLA:
        this.#mostrarAccion(`${nombre} · en cola`, "enviando");
        break;
      case ESTADO_ENVIO.ACEPTADO:
        this.#mostrarAccion(`${nombre} · aceptado por la API`, "aceptado");
        if (!repeticion) {
          const n = e.respuesta?.clientesNotificados;
          const notificados = Number.isInteger(n) ? ` · ${n} cliente(s) WSS notificados` : "";
          this.actividad.agregar(`${nombre} aceptado (${e.fuente})${notificados}.`, "ok");
        }
        break;
      case ESTADO_ENVIO.RECHAZADO:
        this.#mostrarAccion(e.mensaje, "error");
        this.actividad.agregar(e.mensaje, "error");
        break;
      case ESTADO_ENVIO.ERROR:
        this.#mostrarAccion(`${nombre} · error`, "error");
        this.#manejarErrorApi(e.error, nombre);
        break;
      default:
        break;
    }
  }

  #alEventoWs(evento) {
    this.actividad.mostrarEvento(evento);
    this.demo.manejarEvento(evento);
    const cmd = evento.comando ? ` ${evento.comando}${evento.codigo !== null ? ` (${evento.codigo})` : ""}` : "";
    switch (evento.tipo) {
      case "estado_actual":
        this.actividad.agregar(`WSS estado_actual: último comando${cmd || " ninguno"}.`, "evento");
        break;
      case "movimiento_individual":
        this.#aplicarInterruptor(evento.comando);
        this.actividad.agregar(`WSS ${evento.tipo}${cmd}.`, "evento");
        break;
      case "demo_inicio":
      case "demo_fin":
      case "demo_cancelada":
      case "demo_error":
      case "detener":
        this.actividad.agregar(`WSS ${evento.tipo}${cmd}.`, "evento");
        break;
      case "demo_movimiento": {
        const d = evento.datos;
        this.actividad.agregar(`WSS demo_movimiento ${d.indice}/${d.total}${cmd} · ${d.duracion_ms} ms + ${d.pausa_ms} ms.`, "evento");
        break;
      }
      case "error":
        this.actividad.agregar(`WSS error: ${typeof evento.datos.mensaje === "string" ? evento.datos.mensaje : "sin detalle"}.`, "error");
        break;
      default:
        break;
    }
  }

  // ------------------------------------------------------------------ clave
  async #pedirClave(mensaje = "") {
    const clave = await this.dialogo.pedir(mensaje);
    if (clave && this.auth.guardar(clave)) {
      this.actividad.agregar("Clave de operador guardada solo en esta pestaña.", "ok");
    }
    this.#actualizarClaveUI();
    this.#actualizarHabilitacion();
  }

  #manejarErrorApi(error, contexto) {
    if (error?.status === 401 || error?.status === 403) {
      this.auth.borrar();
      this.#actualizarClaveUI();
      this.#actualizarHabilitacion();
      this.actividad.agregar(`${contexto}: ${error.message}`, "error");
      this.#pedirClave(error.message);
      return;
    }
    this.actividad.agregar(`${contexto}: ${error?.message ?? "error desconocido"}`, "error");
  }

  #actualizarClaveUI() {
    const tiene = this.auth.tieneClave;
    this.avisoClave.hidden = tiene;
    this.btnClave.querySelector(".btn-clave-texto").textContent = tiene ? "Cambiar" : "Clave";
  }

  // ------------------------------------------------------------------ estado de la vista
  #actualizarHabilitacion() {
    const base = this.#datosCargados && this.auth.tieneClave;
    const demo = this.demo.enEjecucion;
    this.joystick.setHabilitado(base && !demo && this.#catalogo.direccionesDisponibles().length > 0);
    this.botones.setHabilitado(base && !demo);
    this.btnDetener.disabled = !base;
    this.btnDetener.querySelector(".btn-detener-texto").textContent = demo ? "DETENER DEMO" : "DETENER";
    this.vistaDemo.setHabilitado(base);
  }

  #mostrarAccion(texto, estado) {
    this.estadoAccion.textContent = texto;
    this.estadoAccion.dataset.estado = estado;
  }

  #verificarContenidoMixto() {
    const inseguro = CONFIG.API_BASE_URL.startsWith("http:") || CONFIG.WS_BASE_URL.startsWith("ws:");
    if (location.protocol === "https:" && inseguro) {
      this.actividad.agregar("Configuración insegura: una página HTTPS no puede usar http:// ni ws:// (contenido mixto).", "error");
    }
  }
}

new AppControl().iniciar().catch((error) => console.error("No se pudo iniciar la aplicación", error));
