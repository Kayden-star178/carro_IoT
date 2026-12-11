// Despachador del gemelo: centraliza las cuatro entradas (joystick, gestos, giroscopio, voz), el modo
// DEMO/REAL y la animación por eventos WSS. Sin DOM ni red: las dependencias se inyectan (DIP).
//
// Reglas:
//  - Una sola entrada activa; cambiar de entrada pide STOP.
//  - DEMO: anima localmente, nunca escribe en la API.
//  - REAL: el gemelo es ESPEJO de los eventos WSS válidos (pose estimada: no hay telemetría).
//    Enviar exige habilitación explícita, que a su vez exige calibración, sesión y WSS en línea.
//  - Un HTTP 201 es «aceptado», no ejecución: la animación REAL solo sale de eventos WSS.
//  - Eventos: filtro por tipo, sin duplicados ni obsoletos (marca temporal anterior a la última).
//  - Pérdida del WSS: desarma, parada visual y solicita STOP (avisa si no se pudo confirmar).
import { Emisor } from "../utils/emisor.js";

export const ENTRADAS = Object.freeze(["joystick", "gestos", "giroscopio", "voz"]);
export const MODOS = Object.freeze({ DEMO: "DEMO", REAL: "REAL" });
export const DURACION_MOVIMIENTO_S = 1;   // igual que DURACION_INDIVIDUAL_MS del firmware
const EVENTOS_ANIMABLES = new Set(["movimiento_individual", "demo_movimiento", "detener", "demo_cancelada", "demo_fin", "demo_error"]);

export class DespachadorGemelo extends Emisor {
  #estado;
  #enviarReal;
  #detenerReal;
  #modo = MODOS.DEMO;
  #entrada = "joystick";
  #habilitado = false;
  #wss = false;
  #sesion = false;
  #calibrado = false;
  #vistos = new Set();
  #ultimaMarca = -Infinity;
  ultimo = null;          // { comando, fuente, etapa, t }

  /**
   * @param {{estado: import("./cinematica.js").EstadoGemelo,
   *          enviarReal: (comando: string, fuente: string) => void,
   *          detenerReal: (fuente: string) => Promise<boolean>}} deps
   */
  constructor({ estado, enviarReal, detenerReal }) {
    super();
    this.#estado = estado;
    this.#enviarReal = enviarReal;
    this.#detenerReal = detenerReal;
  }

  get modo() { return this.#modo; }
  get entrada() { return this.#entrada; }
  get habilitado() { return this.#habilitado; }
  get poseEstimada() { return this.#modo === MODOS.REAL; }

  /** Requisitos para ENVIAR en REAL (el espejo solo necesita WSS). */
  requisitosEnvio() {
    const r = { calibrado: this.#calibrado, sesion: this.#sesion, wss: this.#wss };
    return { ...r, todos: Object.values(r).every(Boolean) };
  }

  setContexto({ wss, sesion, calibrado } = {}) {
    const antesWss = this.#wss;
    if (sesion !== undefined) this.#sesion = Boolean(sesion);
    if (calibrado !== undefined) this.#calibrado = Boolean(calibrado);
    if (wss !== undefined) this.#wss = Boolean(wss);
    if (antesWss && !this.#wss && this.#modo === MODOS.REAL) this.#perdidaWss();
    if (this.#habilitado && !this.requisitosEnvio().todos) this.#deshabilitar("se perdió un requisito de envío");
    this.emit("cambio", this.resumen());
  }

  setModo(modo) {
    if (!Object.values(MODOS).includes(modo) || modo === this.#modo) return { ok: modo === this.#modo, motivo: "" };
    this.detener("cambio de modo");
    this.#habilitado = false;
    this.#modo = modo;
    this.#vistos.clear();
    this.#ultimaMarca = -Infinity;
    this.emit("aviso", { nivel: "info", texto: modo === MODOS.REAL
      ? "Modo REAL: el gemelo refleja los eventos WSS (pose estimada). Enviar requiere habilitación."
      : "Modo DEMO: animación local; no se escribe en la API." });
    this.emit("cambio", this.resumen());
    return { ok: true, motivo: "" };
  }

  /** Habilitación explícita del envío REAL. */
  habilitar(si) {
    if (!si) { this.#deshabilitar("desarmado por la persona usuaria"); return { ok: true, motivo: "" }; }
    if (this.#modo !== MODOS.REAL) return { ok: false, motivo: "Cambia a modo REAL primero." };
    const r = this.requisitosEnvio();
    if (!r.todos) {
      const faltan = Object.entries(r).filter(([k, v]) => k !== "todos" && !v).map(([k]) => k);
      return { ok: false, motivo: `Falta: ${faltan.join(", ")}.` };
    }
    this.#habilitado = true;
    this.emit("aviso", { nivel: "error", texto: "REAL HABILITADO: las órdenes se envían al vehículo. Watchdog físico y parada local deben estar listos." });
    this.emit("cambio", this.resumen());
    return { ok: true, motivo: "" };
  }

  cambiarEntrada(entrada) {
    if (!ENTRADAS.includes(entrada) || entrada === this.#entrada) return false;
    this.detener(`cambio de entrada (${this.#entrada} → ${entrada})`);
    this.#entrada = entrada;
    this.emit("cambio", this.resumen());
    return true;
  }

  /**
   * Una entrada pide un comando. Solo la entrada activa puede pedir.
   * @returns {{ok: boolean, motivo: string}}
   */
  solicitar(comando, fuente) {
    if (fuente !== this.#entrada) return { ok: false, motivo: `La entrada activa es ${this.#entrada}.` };
    if (comando === "DETENER") { this.detener(fuente); return { ok: true, motivo: "" }; }
    if (this.#modo === MODOS.DEMO) {
      const animado = this.#estado.aplicar(comando, DURACION_MOVIMIENTO_S);
      this.#registrar(comando, fuente, animado ? "simulado (DEMO)" : "sin animación en el gemelo");
      return { ok: true, motivo: "" };
    }
    if (!this.#habilitado) return { ok: false, motivo: "REAL desarmado: habilita el envío para mandar órdenes." };
    this.#enviarReal(comando, fuente);
    this.#registrar(comando, fuente, "solicitado");
    return { ok: true, motivo: "" };
  }

  /** Resultado HTTP de un envío REAL (no anima: aceptar no es ejecutar). */
  alResultadoHttp({ comando, aceptado, mensaje }) {
    if (!this.ultimo || this.ultimo.comando !== comando) return;
    this.#registrar(comando, this.ultimo.fuente, aceptado ? "aceptado por la API (HTTP)" : `error HTTP: ${mensaje ?? ""}`);
  }

  /** Evento WSS ya filtrado por vehículo en el SocketClient. */
  alEvento(e) {
    if (!e || !EVENTOS_ANIMABLES.has(e.tipo)) return "ignorado";
    const marca = Date.parse(e.marca_temporal ?? "");
    const clave = `${e.tipo}|${e.codigo}|${e.marca_temporal}`;
    if (this.#vistos.has(clave)) return "duplicado";
    if (Number.isFinite(marca) && marca < this.#ultimaMarca) return "obsoleto";
    this.#vistos.add(clave);
    if (this.#vistos.size > 500) this.#vistos = new Set([...this.#vistos].slice(-250));
    if (Number.isFinite(marca)) this.#ultimaMarca = marca;
    if (this.#modo !== MODOS.REAL) return "solo DEMO";
    if (e.tipo === "detener" || e.tipo.startsWith("demo_") && e.tipo !== "demo_movimiento") {
      this.#estado.detener();
      this.#registrar("DETENER", "WSS", `evento ${e.tipo}`);
      return "animado";
    }
    if (e.comando === "DETENER") { this.#estado.detener(); this.#registrar("DETENER", "WSS", "evento recibido"); return "animado"; }
    const dur = e.tipo === "demo_movimiento" && Number.isFinite(e.datos?.duracion_ms) ? e.datos.duracion_ms / 1000 : DURACION_MOVIMIENTO_S;
    const animado = this.#estado.aplicar(e.comando, dur);
    this.#registrar(e.comando, "WSS", animado ? "evento recibido · pose estimada" : "evento recibido (sin animación)");
    return "animado";
  }

  /** STOP prioritario: parada visual inmediata y, en REAL con sesión, DETENER real. */
  async detener(fuente) {
    this.#estado.detener();
    this.#registrar("DETENER", fuente, this.#modo === MODOS.REAL ? "solicitado" : "simulado (DEMO)");
    if (this.#modo === MODOS.REAL && this.#sesion) {
      const ok = await this.#detenerReal(fuente).catch(() => false);
      if (!ok) this.emit("aviso", { nivel: "error", texto: "No se pudo confirmar el DETENER con la API: verifica el vehículo físicamente." });
    }
  }

  resumen() {
    return { modo: this.#modo, entrada: this.#entrada, habilitado: this.#habilitado, requisitos: this.requisitosEnvio(), poseEstimada: this.poseEstimada, ultimo: this.ultimo };
  }

  #perdidaWss() {
    this.#deshabilitar("se perdió el WebSocket");
    this.#estado.detener();
    this.emit("aviso", { nivel: "error", texto: "WebSocket perdido: gemelo detenido. Se solicita STOP; la pose ya no refleja eventos." });
    if (this.#sesion) {
      this.#detenerReal("pérdida de WSS").then((ok) => {
        this.emit("aviso", ok
          ? { nivel: "aviso", texto: "STOP aceptado por la API, pero sin WSS no hay confirmación de evento." }
          : { nivel: "error", texto: "STOP sin confirmar: no hay conectividad. Usa la parada física." });
      }).catch(() => {});
    }
  }

  #deshabilitar(motivo) {
    if (!this.#habilitado) return;
    this.#habilitado = false;
    this.emit("aviso", { nivel: "aviso", texto: `REAL desarmado: ${motivo}.` });
    this.emit("cambio", this.resumen());
  }

  #registrar(comando, fuente, etapa) {
    this.ultimo = { comando, fuente, etapa, t: Date.now() };
    this.emit("ultimo", this.ultimo);
  }
}

// ------------------------------------------------------------------ calibración
const LLAVE = "gemelo.calibracion";
/** Velocidades medidas por la persona (no son secretas). null si no hay calibración completa. */
export function leerCalibracion(almacen = globalThis.localStorage) {
  try {
    const c = JSON.parse(almacen?.getItem(LLAVE) ?? "null");
    if (!c) return null;
    const campos = ["avance", "giro", "cabina", "brazo"];
    return campos.every((k) => Number.isFinite(c[k]) && c[k] > 0 && c[k] < 1000) ? c : null;
  } catch { return null; }
}

export function guardarCalibracion(datos, almacen = globalThis.localStorage) {
  const c = { avance: +datos.avance, giro: +datos.giro, cabina: +datos.cabina, brazo: +datos.brazo, fecha: new Date().toISOString() };
  if (!["avance", "giro", "cabina", "brazo"].every((k) => Number.isFinite(c[k]) && c[k] > 0 && c[k] < 1000)) return null;
  almacen?.setItem(LLAVE, JSON.stringify(c));
  return c;
}
