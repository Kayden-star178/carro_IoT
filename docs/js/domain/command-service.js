// Servicio ÚNICO de envío de comandos: lo usan joystick, botones y DETENER.
//
// Reglas:
// - Valida que el código exista y esté activo en el catálogo.
// - Una sola solicitud de movimiento en vuelo; si llegan más, solo se conserva la última
//   (evita ráfagas de POST y comandos incompatibles simultáneos).
// - DETENER tiene prioridad absoluta: vacía la cola y se envía de inmediato, sin esperar.
//   Si una solicitud anterior termina DESPUÉS de un DETENER, se reenvía DETENER.
// - Durante una DEMO, DETENER cancela la DEMO (la API rechaza movimientos con 409).
import { Emisor } from "../utils/emisor.js";

export const ESTADO_ENVIO = Object.freeze({
  EN_COLA: "en_cola",
  ENVIANDO: "enviando",
  ACEPTADO: "aceptado",
  ERROR: "error",
  RECHAZADO: "rechazado",
});

export class CommandService extends Emisor {
  #api;
  #catalogo = null;
  #demoActiva;
  #cancelarDemo;
  #secuencia = 0;
  #ultimoDetener = 0;
  #enVuelo = null;      // {seq, codigo}
  #pendiente = null;    // {codigo, fuente}

  /**
   * @param {{api: import("../api/vehiculo-api.js").VehiculoApi,
   *          demoActiva: () => boolean, cancelarDemo: () => Promise<void>}} deps
   */
  constructor({ api, demoActiva, cancelarDemo }) {
    super();
    this.#api = api;
    this.#demoActiva = demoActiva;
    this.#cancelarDemo = cancelarDemo;
  }

  set catalogo(catalogo) {
    this.#catalogo = catalogo;
  }

  get ocupado() {
    return this.#enVuelo !== null;
  }

  /** Envía un comando del catálogo. Devuelve sin esperar si queda en cola. */
  async enviar(codigo, fuente = "boton") {
    const comando = this.#catalogo?.porCodigo(codigo);
    if (!comando) {
      this.emit("estado", { codigo, fuente, estado: ESTADO_ENVIO.RECHAZADO, mensaje: "Comando no disponible en el catálogo." });
      return;
    }
    if (comando.codigo === this.#catalogo.detener?.codigo) {
      await this.detener(fuente);
      return;
    }
    if (this.#demoActiva()) {
      this.emit("estado", { codigo, fuente, comando: comando.nombre, estado: ESTADO_ENVIO.RECHAZADO,
        mensaje: "Hay una DEMO en ejecución: cancélala o pulsa DETENER." });
      return;
    }
    if (this.#enVuelo) {
      this.#pendiente = { codigo, fuente };
      this.emit("estado", { codigo, fuente, comando: comando.nombre, estado: ESTADO_ENVIO.EN_COLA });
      return;
    }
    await this.#enviarMovimiento(comando, fuente);
  }

  /** Prioridad absoluta: vacía la cola y detiene (o cancela la DEMO en curso). */
  async detener(fuente = "detener") {
    this.#pendiente = null;
    this.#ultimoDetener = ++this.#secuencia;

    if (this.#demoActiva()) {
      this.emit("estado", { codigo: null, fuente, comando: "CANCELAR DEMO", estado: ESTADO_ENVIO.ENVIANDO });
      try {
        await this.#cancelarDemo();
        this.emit("estado", { codigo: null, fuente, comando: "CANCELAR DEMO", estado: ESTADO_ENVIO.ACEPTADO });
      } catch (error) {
        this.emit("estado", { codigo: null, fuente, comando: "CANCELAR DEMO", estado: ESTADO_ENVIO.ERROR, error });
      }
      return;
    }

    const detener = this.#catalogo?.detener;
    if (!detener) {
      this.emit("estado", { codigo: null, fuente, estado: ESTADO_ENVIO.RECHAZADO,
        mensaje: "El catálogo no tiene el comando DETENER." });
      return;
    }
    await this.#post(detener, fuente, this.#ultimoDetener);
  }

  async #enviarMovimiento(comando, fuente) {
    const seq = ++this.#secuencia;
    this.#enVuelo = { seq, codigo: comando.codigo };
    try {
      await this.#post(comando, fuente, seq);
    } finally {
      if (this.#enVuelo?.seq === seq) this.#enVuelo = null;
      const siguiente = this.#pendiente;
      this.#pendiente = null;
      if (siguiente) this.enviar(siguiente.codigo, siguiente.fuente);
    }
  }

  async #post(comando, fuente, seq) {
    const base = { codigo: comando.codigo, comando: comando.nombre, fuente, seq };
    this.emit("estado", { ...base, estado: ESTADO_ENVIO.ENVIANDO });
    try {
      const respuesta = await this.#api.enviarMovimiento(comando.codigo);
      this.emit("estado", { ...base, estado: ESTADO_ENVIO.ACEPTADO, respuesta });

      // Respuesta tardía de un movimiento enviado antes del último DETENER: reforzar el paro.
      const esDetener = comando.codigo === this.#catalogo?.detener?.codigo;
      if (!esDetener && seq < this.#ultimoDetener && this.#catalogo?.detener) {
        this.emit("aviso", "Un movimiento terminó después de DETENER; se reenvía DETENER.");
        await this.#post(this.#catalogo.detener, "refuerzo", ++this.#secuencia);
      }
    } catch (error) {
      this.emit("estado", { ...base, estado: ESTADO_ENVIO.ERROR, error });
    }
  }
}
