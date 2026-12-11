// Vista CONTROL: joystick, botones del catálogo, DETENER y DEMO.
// Recibe del armazón (app.js) los servicios compartidos: API, clave, WebSocket, actividad y diálogo.
import { CONFIG } from "../config.js";
import { Catalogo } from "../domain/catalogo.js";
import { CommandService, ESTADO_ENVIO } from "../domain/command-service.js";
import { DemoService } from "../domain/demo-service.js";
import { ESTADO_WS } from "../ws/socket-client.js";
import { Joystick } from "../ui/joystick.js";
import { BotonesComando } from "../ui/botones-comando.js";
import { VistaDemo } from "../ui/vista-demo.js";
import { $ } from "../utils/dom.js";

const REINTENTO_CARGA_MS = 10000;
const LLAVE_INTERRUPTORES = "control-iot.interruptores";

export class VistaControl {
  #catalogo = new Catalogo();
  #datosCargados = false;
  #repeticion = null;
  #joystickMoviendo = false;

  /**
   * @param {{api, auth, socket, actividad, alSesionTerminada, sinDemo?: boolean, codigosPermitidos?: Set<number>|null}} compartidos
   *   sinDemo / codigosPermitidos: modo INVITADO (sin DEMO y solo los comandos que el modelo permite).
   */
  constructor({ api, auth, socket, actividad, alSesionTerminada, sinDemo = false, codigosPermitidos = null }) {
    this.sinDemo = sinDemo;
    this.codigosPermitidos = codigosPermitidos;
    this.api = api;
    this.auth = auth;
    this.socket = socket;
    this.actividad = actividad;
    this.alSesionTerminada = alSesionTerminada ?? (() => {});
    this.demo = new DemoService(this.api);
    this.comandos = new CommandService({
      api: this.api,
      demoActiva: () => this.demo.enEjecucion,
      cancelarDemo: () => this.demo.cancelar(),
    });
    this.joystick = new Joystick($("#joystick"), {
      zonaNeutra: CONFIG.JOYSTICK_ZONA_NEUTRA,
      histeresis: CONFIG.JOYSTICK_HISTERESIS,
    });
    this.botones = new BotonesComando($("#botones"));
    this.vistaDemo = new VistaDemo($("#zona-demo"), {
      alIniciar: (id) => this.#iniciarDemo(id),
      alCancelar: () => this.comandos.detener("demo"),
    });
    this.btnDetener = $("#btn-detener");
    this.estadoAccion = $("#estado-accion");
    this.nombreVehiculo = $("#nombre-vehiculo");
  }

  /** Catálogo ya cargado (lo reutiliza el gemelo; respeta los códigos permitidos del invitado). */
  get catalogo() {
    return this.#catalogo;
  }

  async iniciar() {
    this.#conectarEventos();
    this.#actualizarHabilitacion();
    await this.#cargarDatos();
  }

  // ------------------------------------------------------------------ carga
  async #cargarDatos() {
    try {
      const vehiculo = await this.api.vehiculo();
      if (!vehiculo) throw new Error("Respuesta de vehículo no válida.");
      this.nombreVehiculo.textContent = vehiculo.nombre;
      if (!vehiculo.activo) this.actividad.agregar("El vehículo está inactivo en la API: los movimientos serán rechazados.", "error");

      let comandos = await this.api.comandos();
      if (this.codigosPermitidos) comandos = comandos.filter((c) => this.codigosPermitidos.has(c.codigo));
      this.#catalogo = new Catalogo(comandos);
      this.comandos.catalogo = this.#catalogo;
      this.joystick.setDireccionesDisponibles(this.#catalogo.direccionesDisponibles());
      this.botones.renderizar(this.#catalogo.interruptores(), this.#catalogo.secundarios(), {
        alPulsar: (codigo) => this.#enviarDesdeBoton(codigo),
        alAlternar: (clave) => this.#alternar(clave),
      });
      this.#restaurarInterruptores();
      if (!this.#catalogo.detener) this.actividad.agregar("El catálogo no tiene DETENER: el paro solo cancelará DEMO.", "error");

      if (this.sinDemo) {
        $("#zona-demo").hidden = true;
      } else {
        this.vistaDemo.renderizarLista(await this.demo.cargar());
        await this.demo.sincronizar();
      }

      this.#datosCargados = true;
      this.actividad.agregar("Catálogo de comandos cargado desde la API.", "ok");
    } catch (error) {
      this.#datosCargados = false;
      const motivo = error?.status === 404 ? `El vehículo ${this.api.idVehiculo} no existe en la API.` : error.message;
      this.nombreVehiculo.textContent = "Vehículo no disponible";
      this.actividad.agregar(`No se pudieron cargar los datos: ${motivo} Reintento en ${REINTENTO_CARGA_MS / 1000} s.`, "error");
      setTimeout(() => this.#cargarDatos(), REINTENTO_CARGA_MS);
    } finally {
      this.#actualizarHabilitacion();
    }
  }

  // ------------------------------------------------------------------ eventos
  #conectarEventos() {
    // WebSocket compartido: al reconectar se resincroniza la DEMO; los eventos actualizan la vista.
    this.socket.on("estado", (e) => {
      if (e.estado === ESTADO_WS.EN_LINEA && this.#datosCargados && !this.sinDemo) this.demo.sincronizar().catch(() => {});
    });
    this.socket.on("evento", (evento) => this.#alEventoWs(evento));

    // Joystick: un envío por cambio de dirección; al soltar, DETENER.
    this.joystick.on("direccion", (direccion) => this.#alDireccion(direccion));

    // DETENER (botón y tecla Escape) con prioridad absoluta.
    this.btnDetener.addEventListener("click", () => this.#detener("detener"));
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && !document.querySelector("dialog[open]") && document.body.dataset.vista === "control") {
        this.#detener("tecla Escape");
      }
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
      this.actividad.agregar("Para DETENER inicia sesión.", "error");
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

  // ------------------------------------------------------------------ errores
  #manejarErrorApi(error, contexto) {
    this.actividad.agregar(`${contexto}: ${error?.message ?? "error desconocido"}`, "error");
    if (error?.status === 401) this.alSesionTerminada();   // sesión vencida o revocada
  }

  /** La vista de DEMO avisa cuando cambia la lista (crear, renombrar, eliminar). */
  async recargarDemos() {
    if (!this.#datosCargados || this.sinDemo) return;
    try {
      this.vistaDemo.renderizarLista(await this.demo.cargar());
    } catch (error) {
      this.#manejarErrorApi(error, "No se pudo actualizar la lista de DEMO");
    }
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

}

