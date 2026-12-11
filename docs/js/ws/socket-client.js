// Sesión WebSocket (WSS) real del navegador con el backend.
// Estados: conectando, en_linea, reconectando, desconectado. Reconexión con espera creciente.
// IMPORTANTE: esta conexión es la del navegador; NO indica que el vehículo físico esté en línea.
import { Emisor } from "../utils/emisor.js";
import { eventoWs } from "../utils/validacion.js";

export const ESTADO_WS = Object.freeze({
  CONECTANDO: "conectando",
  EN_LINEA: "en_linea",
  RECONECTANDO: "reconectando",
  DESCONECTADO: "desconectado",
});

const CIERRE_VEHICULO_INEXISTENTE = 4404;
const CIERRE_SIN_PERMISO = 4403;   // perdió el acceso a la unidad (reasignada, soporte revocado…)

export class SocketClient extends Emisor {
  #url;
  #idVehiculo;
  #pingMs;
  #minMs;
  #maxMs;
  #ws = null;
  #intentos = 0;
  #temporizadorReintento = null;
  #temporizadorPing = null;
  #manual = false;
  #obtenerUrl;
  estado = ESTADO_WS.DESCONECTADO;

  /**
   * obtenerUrl (opcional): función async que devuelve la URL con un ticket NUEVO de un solo uso
   * (POST /vehiculos/{id}/ws-ticket). Se llama en cada conexión y reconexión.
   */
  constructor({ url, idVehiculo, pingMs, reintentoMinMs, reintentoMaxMs, obtenerUrl }) {
    super();
    this.#url = url;
    this.#obtenerUrl = obtenerUrl ?? null;
    this.#idVehiculo = idVehiculo;
    this.#pingMs = pingMs;
    this.#minMs = reintentoMinMs;
    this.#maxMs = reintentoMaxMs;

    window.addEventListener("online", () => this.reconectarAhora());
    window.addEventListener("offline", () => this.#ws?.close());
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "visible" && this.estado === ESTADO_WS.DESCONECTADO && !this.#manual) {
        this.reconectarAhora();
      }
    });
  }

  get url() {
    return this.#url;
  }

  conectar() {
    this.#manual = false;
    this.#abrir(false);
  }

  desconectar() {
    this.#manual = true;
    clearTimeout(this.#temporizadorReintento);
    this.#ws?.close(1000, "cierre manual");
  }

  reconectarAhora() {
    if (this.#manual) return;
    if (this.#ws && (this.#ws.readyState === WebSocket.OPEN || this.#ws.readyState === WebSocket.CONNECTING)) return;
    clearTimeout(this.#temporizadorReintento);
    this.#abrir(true);
  }

  async #abrir(esReintento) {
    this.#cambiar(esReintento ? ESTADO_WS.RECONECTANDO : ESTADO_WS.CONECTANDO, { intento: this.#intentos + 1 });
    let url = this.#url;
    if (this.#obtenerUrl) {
      try {
        url = await this.#obtenerUrl();
      } catch (error) {
        this.emit("error", `No se pudo pedir el ticket del WebSocket: ${error?.message ?? "error"}`);
        if (error?.status === 401) return;           // sesión terminada: la app vuelve al inicio de sesión
        if (error?.status === 403 || error?.status === 404) {
          this.#manual = true;
          this.#cambiar(ESTADO_WS.DESCONECTADO, { codigo: error.status });
          this.emit("sin_acceso", error.message);
          return;
        }
        this.#programarReintento();
        return;
      }
      if (this.#manual) return;
    }
    let ws;
    try {
      ws = new WebSocket(url);
    } catch (error) {
      this.emit("error", "URL de WebSocket inválida.");
      this.#programarReintento();
      return;
    }
    this.#ws = ws;

    ws.addEventListener("open", () => {
      this.#intentos = 0;
      this.#cambiar(ESTADO_WS.EN_LINEA);
      this.#iniciarPing();
    });

    ws.addEventListener("message", (mensaje) => this.#recibir(mensaje.data));

    ws.addEventListener("error", () => {
      this.emit("error", "Error en la conexión WebSocket.");
    });

    ws.addEventListener("close", (cierre) => {
      if (this.#ws !== ws) return;   // un socket viejo no afecta al actual
      clearInterval(this.#temporizadorPing);
      this.#ws = null;
      if (this.#manual) {
        this.#cambiar(ESTADO_WS.DESCONECTADO, { codigo: cierre.code });
        return;
      }
      if (cierre.code === CIERRE_VEHICULO_INEXISTENTE) {
        this.emit("error", `El vehículo ${this.#idVehiculo} no existe en la API.`);
      }
      if (cierre.code === CIERRE_SIN_PERMISO) {
        this.#manual = true;
        this.#cambiar(ESTADO_WS.DESCONECTADO, { codigo: cierre.code });
        this.emit("sin_acceso", "Ya no tienes acceso a esta unidad.");
        return;
      }
      this.#programarReintento(cierre.code);
    });
  }

  #recibir(datosCrudos) {
    if (typeof datosCrudos !== "string" || datosCrudos.length > 20000) return;
    let json;
    try {
      json = JSON.parse(datosCrudos);
    } catch {
      return;
    }
    const evento = eventoWs(json);
    if (!evento) return;
    if (evento.id_vehiculo !== null && evento.id_vehiculo !== this.#idVehiculo) return;
    if (evento.tipo === "pong") return;
    this.emit("evento", evento);
  }

  #iniciarPing() {
    clearInterval(this.#temporizadorPing);
    this.#temporizadorPing = setInterval(() => {
      if (this.#ws?.readyState === WebSocket.OPEN) this.#ws.send("ping");
    }, this.#pingMs);
  }

  #programarReintento(codigo) {
    this.#intentos += 1;
    const espera = Math.min(this.#maxMs, this.#minMs * 2 ** Math.min(this.#intentos - 1, 6));
    this.#cambiar(ESTADO_WS.DESCONECTADO, { codigo, reintentoEnMs: espera });
    clearTimeout(this.#temporizadorReintento);
    this.#temporizadorReintento = setTimeout(() => this.#abrir(true), espera);
  }

  #cambiar(estado, detalle = {}) {
    this.estado = estado;
    this.emit("estado", { estado, ...detalle });
  }
}
