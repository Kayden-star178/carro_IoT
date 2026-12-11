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
  estado = ESTADO_WS.DESCONECTADO;

  constructor({ url, idVehiculo, pingMs, reintentoMinMs, reintentoMaxMs }) {
    super();
    this.#url = url;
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

  #abrir(esReintento) {
    this.#cambiar(esReintento ? ESTADO_WS.RECONECTANDO : ESTADO_WS.CONECTANDO, { intento: this.#intentos + 1 });
    let ws;
    try {
      ws = new WebSocket(this.#url);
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
