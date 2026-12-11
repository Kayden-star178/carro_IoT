// Control seguro de comandos: máquina de estados PURA (sin DOM ni red; el tiempo se inyecta).
// Recibe la propuesta del motor de gestos en cada fotograma y decide CUÁNDO pedir un comando.
//
// Reglas:
//  - Inicia DESARMADO. Desarmado no pide nada (solo muestra qué pediría).
//  - Un gesto debe mantenerse estable `estableMs` (250 ms) para pedir su comando.
//  - Pérdida de seguimiento o gesto ambiguo durante `perdidaMs` (200 ms) → DETENER.
//  - Ambos puños, conflicto entre manos o botón DETENER → DETENER inmediato.
//  - Un solo movimiento activo; se pide solo cuando CAMBIA (nunca por fotograma).
//  - Los comandos de pulso (LUZ) se piden una vez por gesto.
//  - Desarmar (cámara cerrada, página oculta, error HTTP/WSS…) pide DETENER si algo estaba activo.
import { COMANDOS_PULSO, TABLA_GESTOS } from "./gesture-engine.js";

export const PARO = TABLA_GESTOS.paro;

export class ControladorComandos {
  #estableMs;
  #perdidaMs;
  #armado = false;
  #activo = null;          // último comando pedido que sigue vigente (movimiento o DETENER)
  #candidato = null;       // { clave, desde }
  #perdidaDesde = null;
  #pulsoHecho = null;      // gesto de pulso ya disparado (hasta que cambie)

  constructor({ estableMs = 250, perdidaMs = 200 } = {}) {
    this.#estableMs = estableMs;
    this.#perdidaMs = perdidaMs;
  }

  get armado() { return this.#armado; }
  get activo() { return this.#activo; }
  get estableMs() { return this.#estableMs; }
  get perdidaMs() { return this.#perdidaMs; }

  ajustar({ estableMs, perdidaMs } = {}) {
    if (Number.isFinite(estableMs) && estableMs >= 50) this.#estableMs = estableMs;
    if (Number.isFinite(perdidaMs) && perdidaMs >= 50) this.#perdidaMs = perdidaMs;
  }

  armar() {
    this.#armado = true;
    this.#activo = null;
    this.#candidato = null;
    this.#perdidaDesde = null;
    this.#pulsoHecho = null;
  }

  /** @returns {{comando: string, motivo: string}|null} DETENER si estaba armado y había algo activo. */
  desarmar(motivo) {
    const estaba = this.#armado;
    const habiaMovimiento = this.#activo !== null && this.#activo !== PARO;
    this.#armado = false;
    this.#candidato = null;
    this.#perdidaDesde = null;
    this.#pulsoHecho = null;
    if (estaba && habiaMovimiento) {
      this.#activo = PARO;
      return { comando: PARO, motivo: `Desarmado: ${motivo}` };
    }
    this.#activo = null;
    return null;
  }

  /** Botón o tecla DETENER: siempre se pide, con prioridad. */
  paroManual(motivo = "Botón DETENER") {
    this.#candidato = null;
    this.#activo = PARO;
    return { comando: PARO, motivo };
  }

  /**
   * @param {{tipo: string, comando: string|null, motivo: string}} propuesta  salida de MotorGestos.interpretar
   * @param {number} ahora  tiempo monotónico en ms (performance.now())
   * @returns {{comando: string, motivo: string}|null}
   */
  actualizar(propuesta, ahora) {
    const { tipo, comando, motivo } = propuesta;

    // 1) Paro prioritario: ambos puños o conflicto entre manos → inmediato.
    if (tipo === "PARO" || tipo === "CONFLICTO") {
      this.#candidato = null;
      this.#perdidaDesde = null;
      return this.#pedir(PARO, motivo, true);
    }

    // 2) Pérdida de seguimiento o gesto ambiguo sostenido → DETENER.
    if (tipo === "SIN_MANOS" || tipo === "AMBIGUO") {
      this.#candidato = null;
      this.#pulsoHecho = null;
      this.#perdidaDesde ??= ahora;
      if (ahora - this.#perdidaDesde >= this.#perdidaMs && this.#activo !== null && this.#activo !== PARO) {
        return this.#pedir(PARO, `${motivo} durante ${Math.round(ahora - this.#perdidaDesde)} ms`);
      }
      return null;
    }
    this.#perdidaDesde = null;

    // 3) Gesto estable: NEUTRO, MOVIMIENTO o PULSO.
    const clave = tipo === "NEUTRO" ? "NEUTRO" : `${tipo}:${comando}`;
    if (this.#candidato?.clave !== clave) {
      this.#candidato = { clave, desde: ahora };
      if (tipo !== "PULSO") this.#pulsoHecho = null;
      return null;
    }
    if (ahora - this.#candidato.desde < this.#estableMs) return null;

    if (tipo === "NEUTRO") {
      this.#pulsoHecho = null;
      if (this.#activo !== null && this.#activo !== PARO) return this.#pedir(PARO, "Manos en posición neutra");
      return null;
    }
    if (tipo === "PULSO") {
      if (this.#pulsoHecho === clave || !COMANDOS_PULSO.has(comando)) return null;
      this.#pulsoHecho = clave;
      return this.#armado ? { comando, motivo } : null;     // el pulso no cambia el movimiento activo
    }
    // MOVIMIENTO
    if (this.#activo === comando) return null;
    return this.#pedir(comando, motivo);
  }

  /** Estado para la interfaz: progreso del gesto candidato hacia la confirmación. */
  progreso(ahora) {
    if (!this.#candidato) return 0;
    return Math.min(1, (ahora - this.#candidato.desde) / this.#estableMs);
  }

  #pedir(comando, motivo, aunqueRepita = false) {
    if (!this.#armado) return null;
    if (!aunqueRepita && this.#activo === comando) return null;
    if (aunqueRepita && this.#activo === PARO && comando === PARO) return null;   // no repetir paros
    this.#activo = comando;
    return { comando, motivo };
  }
}

/**
 * Canal de envío: una sola solicitud en vuelo; si llegan más mientras tanto, solo se guarda la
 * ÚLTIMA (DETENER siempre gana). Nada se encola para después de una reconexión.
 * `enviar(comando)` es inyectado: simulación local o HTTP real.
 */
export class CanalComandos {
  #enviar;
  #enVuelo = false;
  #pendiente = null;
  #alResultado;

  /** @param {{enviar: (c: {comando:string, motivo:string}) => Promise<any>, alResultado?: (r: object) => void}} o */
  constructor({ enviar, alResultado = () => {} }) {
    this.#enviar = enviar;
    this.#alResultado = alResultado;
  }

  get ocupado() { return this.#enVuelo; }

  solicitar(pedido) {
    if (!pedido) return;
    if (this.#enVuelo) {
      if (this.#pendiente?.comando !== PARO || pedido.comando === PARO) this.#pendiente = pedido;
      return;
    }
    this.#despachar(pedido);
  }

  /** Resuelve cuando no hay solicitud en vuelo ni pendiente (o al vencer `maxMs`). */
  async esperarLibre(maxMs = 3000) {
    const limite = Date.now() + maxMs;
    while ((this.#enVuelo || this.#pendiente) && Date.now() < limite) await new Promise((r) => setTimeout(r, 25));
  }

  /** Descarta lo pendiente (p. ej. al desarmar o reconectar): no se reproducen comandos viejos. */
  descartar() {
    this.#pendiente = null;
  }

  async #despachar(pedido) {
    this.#enVuelo = true;
    const inicio = Date.now();
    try {
      const respuesta = await this.#enviar(pedido);
      this.#alResultado({ ok: true, pedido, respuesta, ms: Date.now() - inicio });
    } catch (error) {
      this.#alResultado({ ok: false, pedido, error, ms: Date.now() - inicio });
    } finally {
      this.#enVuelo = false;
      const siguiente = this.#pendiente;
      this.#pendiente = null;
      if (siguiente) this.#despachar(siguiente);
    }
  }
}
