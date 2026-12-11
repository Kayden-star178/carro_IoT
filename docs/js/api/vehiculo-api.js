// Operaciones reales de la API usadas por la aplicación de Control (sin CRUD).
import { ENDPOINTS } from "../config.js";
import * as validar from "../utils/validacion.js";

export class VehiculoApi {
  #http;
  #idv;
  #origen;

  constructor(http, idVehiculo, origen) {
    this.#http = http;
    this.#idv = idVehiculo;
    this.#origen = origen;
  }

  get idVehiculo() {
    return this.#idv;
  }

  /** GET /salud -> {"api":"ok","rds":"ok"} o 503 {"error":"base_de_datos_no_disponible"} */
  async salud() {
    const { datos } = await this.#http.get(ENDPOINTS.salud(), { timeoutMs: 6000 });
    return {
      api: datos?.api === "ok",
      rds: datos?.rds === "ok",
    };
  }

  /** GET /vehiculos/{id} */
  async vehiculo() {
    const { datos } = await this.#http.get(ENDPOINTS.vehiculo(this.#idv));
    return validar.vehiculo(datos);
  }

  /** GET /vehiculos/{id}/estado -> último estado guardado en estado_vehiculo (RDS) */
  async estado() {
    const { datos } = await this.#http.get(ENDPOINTS.estado(this.#idv));
    return validar.estadoVehiculo(datos);
  }

  /**
   * GET /vehiculos/{id}/historial -> máximo 10 movimientos INDIVIDUALES, ordenados por el servidor
   * (fecha_hora DESC, id_historial DESC). La ruta no acepta parámetros de límite ni de orden.
   */
  async historial() {
    const { datos } = await this.#http.get(ENDPOINTS.historial(this.#idv));
    return {
      limite: validar.entero(datos?.limite, 10),
      movimientos: validar.lista(datos?.movimientos, validar.registroHistorial),
    };
  }

  /** GET /vehiculos/{id}/comandos */
  async comandos() {
    const { datos } = await this.#http.get(ENDPOINTS.comandos(this.#idv));
    return validar.lista(datos, validar.comando);
  }

  /** GET /vehiculos/{id}/demos */
  async demos() {
    const { datos } = await this.#http.get(ENDPOINTS.demos(this.#idv));
    return validar.lista(datos, validar.demo);
  }

  /** GET /vehiculos/{id}/demos/ejecucion -> {en_ejecucion, id_demo, nombre, movimiento_actual, total_movimientos} */
  async ejecucionDemo() {
    const { datos } = await this.#http.get(ENDPOINTS.ejecucionDemo(this.#idv));
    return {
      enEjecucion: datos?.en_ejecucion === true,
      idDemo: validar.entero(datos?.id_demo, null),
      nombre: validar.texto(datos?.nombre, 80),
      indice: validar.entero(datos?.movimiento_actual, 0),
      total: validar.entero(datos?.total_movimientos, 0),
    };
  }

  /** POST /vehiculos/{id}/movimientos  {"codigo", "origen"} -> 201 */
  async enviarMovimiento(codigo) {
    const { datos } = await this.#http.post(
      ENDPOINTS.movimiento(this.#idv),
      { codigo, origen: this.#origen },
      { autenticado: true },
    );
    return {
      comando: validar.texto(datos?.comando?.nombre, 60),
      codigo: validar.entero(datos?.comando?.codigo, codigo),
      clientesNotificados: validar.entero(datos?.clientes_notificados, 0),
    };
  }

  /** POST /vehiculos/{id}/demos/{id_demo}/iniciar -> 202 */
  async iniciarDemo(idDemo) {
    const { datos } = await this.#http.post(ENDPOINTS.iniciarDemo(this.#idv, idDemo), undefined, {
      autenticado: true,
    });
    return {
      idDemo: validar.entero(datos?.id_demo, idDemo),
      nombre: validar.texto(datos?.nombre, 80),
      total: validar.entero(datos?.total_movimientos, 0),
      duracionMs: validar.entero(datos?.duracion_estimada_ms, 0),
    };
  }

  /** POST /vehiculos/{id}/demos/cancelar -> 200 (409 si no hay DEMO en ejecución) */
  async cancelarDemo() {
    await this.#http.post(ENDPOINTS.cancelarDemo(this.#idv), undefined, { autenticado: true });
  }
}
