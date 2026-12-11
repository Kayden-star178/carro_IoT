// DEMO existentes en la API: consultar, iniciar y cancelar. Sin CRUD.
// La secuencia y la temporización las ejecuta el backend; aquí solo se refleja su avance
// a partir de los eventos WebSocket (demo_inicio, demo_movimiento, demo_fin, demo_cancelada, demo_error).
import { Emisor } from "../utils/emisor.js";
import { entero, texto } from "../utils/validacion.js";

export class DemoService extends Emisor {
  #api;
  #demos = [];
  #operando = false;   // evita dobles clics mientras hay una solicitud de DEMO pendiente
  estado = { enEjecucion: false, idDemo: null, nombre: null, indice: 0, total: 0, comando: null };

  constructor(api) {
    super();
    this.#api = api;
  }

  get demos() {
    return this.#demos;
  }

  get enEjecucion() {
    return this.estado.enEjecucion;
  }

  get operando() {
    return this.#operando;
  }

  async cargar() {
    this.#demos = await this.#api.demos();
    this.emit("lista", this.#demos);
    return this.#demos;
  }

  async sincronizar() {
    const e = await this.#api.ejecucionDemo();
    this.#actualizar({ enEjecucion: e.enEjecucion, idDemo: e.idDemo, nombre: e.nombre,
      indice: e.indice, total: e.total, comando: null });
  }

  async iniciar(idDemo) {
    if (this.estado.enEjecucion || this.#operando) {
      throw new Error("Ya hay una DEMO en ejecución.");
    }
    this.#operando = true;
    this.emit("operando", true);
    try {
      const r = await this.#api.iniciarDemo(idDemo);
      this.#actualizar({ enEjecucion: true, idDemo: r.idDemo, nombre: r.nombre, indice: 0, total: r.total, comando: null });
      return r;
    } finally {
      this.#operando = false;
      this.emit("operando", false);
    }
  }

  async cancelar() {
    this.#operando = true;
    this.emit("operando", true);
    try {
      await this.#api.cancelarDemo();
    } catch (error) {
      // 409: la DEMO ya terminó; se resincroniza en vez de mostrar un falso error.
      if (error?.status === 409) {
        await this.sincronizar().catch(() => {});
        return;
      }
      throw error;
    } finally {
      this.#operando = false;
      this.emit("operando", false);
    }
  }

  /** Actualiza el avance con los eventos del WebSocket. */
  manejarEvento(evento) {
    const d = evento.datos ?? {};
    switch (evento.tipo) {
      case "demo_inicio":
        this.#actualizar({ enEjecucion: true, idDemo: entero(d.id_demo, null), nombre: texto(d.nombre, 80),
          indice: 0, total: entero(d.total_movimientos, 0), comando: null });
        break;
      case "demo_movimiento":
        this.#actualizar({ ...this.estado, enEjecucion: true, indice: entero(d.indice, 0),
          total: entero(d.total, this.estado.total), comando: evento.comando });
        break;
      case "demo_fin":
      case "demo_cancelada":
      case "demo_error":
        this.#actualizar({ ...this.estado, enEjecucion: false, comando: null, fin: evento.tipo });
        break;
      default:
        break;
    }
  }

  #actualizar(nuevo) {
    this.estado = { ...nuevo };
    this.emit("estado", this.estado);
  }
}
