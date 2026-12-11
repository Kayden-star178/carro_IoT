// Historial de movimientos INDIVIDUALES confirmados por la API (respaldada por RDS).
// - Fuente única: GET /vehiculos/{id}/historial (máx. 10, fecha_hora DESC, id_historial DESC).
// - WSS solo DISPARA la sincronización (no hay sondeo continuo).
// - Consultas en serie: si llega otra solicitud mientras una está en curso, se repite UNA vez al
//   terminar; las respuestas fuera de orden se descartan por número de secuencia.
// - Deduplicación por id_historial real y filtro por id_vehiculo.
// - Quitar la fila 11 de la vista nunca borra nada en RDS.
import { Emisor } from "../utils/emisor.js";
import { fechaServidor } from "../utils/fecha.js";

export class HistorialService extends Emisor {
  #api;
  #idVehiculo;
  #maxFilas;
  #esperaMs;
  #registros = [];
  #cargado = false;
  #enCurso = null;
  #repetir = false;
  #secuencia = 0;
  #aplicada = 0;
  #temporizador = null;
  ultimaSincronizacion = null;

  constructor(api, { idVehiculo, maxFilas, esperaMs }) {
    super();
    this.#api = api;
    this.#idVehiculo = idVehiculo;
    this.#maxFilas = maxFilas;
    this.#esperaMs = esperaMs;
  }

  get registros() {
    return this.#registros;
  }

  get cargado() {
    return this.#cargado;
  }

  /** Agrupa disparos seguidos (p. ej. ráfaga de eventos WSS) en una sola consulta. */
  solicitar(motivo = "wss") {
    clearTimeout(this.#temporizador);
    this.#temporizador = setTimeout(() => this.sincronizar(motivo), this.#esperaMs);
  }

  async sincronizar(motivo = "manual") {
    if (this.#enCurso) {
      this.#repetir = true;
      return this.#enCurso;
    }
    const seq = ++this.#secuencia;
    this.emit("cargando", true);
    this.#enCurso = (async () => {
      try {
        const { movimientos } = await this.#api.historial();
        if (seq < this.#aplicada) return;              // respuesta vieja
        this.#aplicada = seq;
        const anteriores = new Set(this.#registros.map((r) => r.id_historial));
        const normalizados = this.#normalizar(movimientos);
        const nuevos = this.#cargado ? normalizados.filter((r) => !anteriores.has(r.id_historial)).map((r) => r.id_historial) : [];
        this.#registros = normalizados;
        this.#cargado = true;
        this.ultimaSincronizacion = new Date();
        this.emit("datos", { registros: normalizados, nuevos, motivo });
      } catch (error) {
        this.emit("error", error);
      } finally {
        this.#enCurso = null;
        this.emit("cargando", false);
        if (this.#repetir) {
          this.#repetir = false;
          this.sincronizar("pendiente");
        }
      }
    })();
    return this.#enCurso;
  }

  #normalizar(movimientos) {
    const vistos = new Set();
    return movimientos
      .filter((r) => r.id_vehiculo === this.#idVehiculo)
      .filter((r) => (vistos.has(r.id_historial) ? false : vistos.add(r.id_historial)))
      .map((r) => ({ ...r, fecha: fechaServidor(r.fecha_hora) }))
      .sort((a, b) => (b.fecha?.getTime() ?? 0) - (a.fecha?.getTime() ?? 0) || b.id_historial - a.id_historial)
      .slice(0, this.#maxFilas);
  }
}
