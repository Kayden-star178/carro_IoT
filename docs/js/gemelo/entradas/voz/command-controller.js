// Control seguro por voz: máquina de estados PURA (sin DOM ni red; tiempo inyectado).
//
// Reglas:
//  - Inicia DESARMADO. Armar es un acto explícito.
//  - La IA solo PROPONE. Cada propuesta vigente (no vencida) se CONFIRMA explícitamente, una vez.
//  - Una propuesta nueva reemplaza a la anterior; cancelar la descarta.
//  - Un solo movimiento activo: un MOVIMIENTO dura `duracion_ms` (simulado) y termina con DETENER.
//  - DETENER directo (sin IA) siempre se puede pedir y anula propuestas y movimientos.
//  - Desarmar (fallo, desconexión, pantalla oculta) descarta la propuesta y pide DETENER si había movimiento.

export const PARO = "DETENER";

export class ControladorVoz {
  #armado = false;
  #propuesta = null;      // { id, codigo, comando, tipo, duracion_ms, expira }
  #activo = null;         // comando de movimiento vigente
  #finMovimiento = null;
  #usadas = new Set();    // ids ya confirmados o cancelados: no se confirman dos veces

  get armado() { return this.#armado; }
  get propuesta() { return this.#propuesta ? { ...this.#propuesta } : null; }
  get activo() { return this.#activo; }

  get estado() {
    if (!this.#armado) return "DESARMADO";
    if (this.#activo) return "MOVIMIENTO";
    return this.#propuesta ? "PROPUESTA" : "ARMADO";
  }

  /** Armar conserva la propuesta vigente (sigue exigiendo confirmación y vence a su hora). */
  armar() {
    this.#armado = true;
    this.#activo = null;
    this.#finMovimiento = null;
  }

  /** @returns {{comando: string, motivo: string}|null} */
  desarmar(motivo) {
    const habia = this.#activo;
    this.#armado = false;
    this.#propuesta = null;
    this.#activo = null;
    this.#finMovimiento = null;
    return habia ? { comando: PARO, motivo: `Desarmado: ${motivo} (había ${habia})` } : null;
  }

  /** Registra una propuesta válida del servicio. Devuelve true si quedó vigente. */
  recibir(p, ahora) {
    if (!p?.valido || this.#usadas.has(p.id_propuesta)) { this.#propuesta = null; return false; }
    this.#propuesta = {
      id: p.id_propuesta, codigo: p.codigo, comando: p.comando, tipo: p.tipo,
      duracion_ms: p.tipo === "MOVIMIENTO" ? p.duracion_ms : 0, expira: ahora + p.vigencia_ms,
    };
    return true;
  }

  vigente(ahora) {
    return Boolean(this.#propuesta) && ahora < this.#propuesta.expira;
  }

  /**
   * Confirmación explícita de la propuesta vigente.
   * @returns {{ok: true, pedido: {comando, motivo, duracion_ms}} | {ok: false, motivo: string}}
   */
  confirmar(id, ahora) {
    if (!this.#armado) return { ok: false, motivo: "Arma el control antes de confirmar." };
    const p = this.#propuesta;
    if (!p) return { ok: false, motivo: "No hay propuesta vigente." };
    if (p.id !== id || this.#usadas.has(id)) return { ok: false, motivo: "La propuesta ya no es la vigente." };
    if (ahora >= p.expira) {
      this.#propuesta = null;
      return { ok: false, motivo: "La propuesta venció; vuelve a decir la orden." };
    }
    this.#usadas.add(id);
    this.#propuesta = null;
    if (p.tipo === "MOVIMIENTO") {
      this.#activo = p.comando;                    // reemplaza cualquier movimiento anterior
      this.#finMovimiento = ahora + p.duracion_ms;
    } else if (p.tipo === "PARO") {
      this.#activo = null;
      this.#finMovimiento = null;
    }
    return { ok: true, pedido: { comando: p.comando, motivo: `Confirmado por voz (${p.tipo.toLowerCase()})`, duracion_ms: p.duracion_ms } };
  }

  cancelar() {
    if (this.#propuesta) this.#usadas.add(this.#propuesta.id);
    this.#propuesta = null;
  }

  /** Avanza el tiempo: termina el movimiento simulado con DETENER y vence propuestas. */
  tick(ahora) {
    if (this.#propuesta && ahora >= this.#propuesta.expira) this.#propuesta = null;
    if (this.#activo && this.#finMovimiento !== null && ahora >= this.#finMovimiento) {
      const c = this.#activo;
      this.#activo = null;
      this.#finMovimiento = null;
      return { comando: PARO, motivo: `Fin de la duración simulada de ${c}` };
    }
    return null;
  }

  /** DETENER directo, sin IA. */
  paroManual(motivo = "Botón DETENER") {
    if (this.#propuesta) this.#usadas.add(this.#propuesta.id);
    this.#propuesta = null;
    this.#activo = null;
    this.#finMovimiento = null;
    return { comando: PARO, motivo };
  }

  restanteMs(ahora) {
    return this.#finMovimiento === null ? 0 : Math.max(0, this.#finMovimiento - ahora);
  }
}

/**
 * Canal de envío: una sola solicitud en vuelo; mientras tanto solo se guarda la ÚLTIMA (DETENER nunca
 * se reemplaza). Nada se encola para después de una reconexión.
 */
export class CanalComandos {
  #enviar;
  #enVuelo = false;
  #pendiente = null;
  #alResultado;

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

  descartar() { this.#pendiente = null; }

  async esperarLibre(maxMs = 3000) {
    const limite = Date.now() + maxMs;
    while ((this.#enVuelo || this.#pendiente) && Date.now() < limite) await new Promise((r) => setTimeout(r, 25));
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
