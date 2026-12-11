// Salud del servidor AWS (21 APIs) y de Amazon RDS, comprobada con GET /salud.
//   200 {"api":"ok","rds":"ok"}                     -> AWS disponible, RDS disponible
//   503 {"error":"base_de_datos_no_disponible"}      -> AWS disponible, RDS no disponible
//   sin respuesta / otro error                       -> AWS no disponible, RDS sin verificar
// El navegador nunca se conecta a RDS: solo informa el diagnóstico que hace el backend.
import { Emisor } from "../utils/emisor.js";

export const ESTADO_API = Object.freeze({ COMPROBANDO: "comprobando", DISPONIBLE: "disponible", NO_DISPONIBLE: "no_disponible" });
export const ESTADO_RDS = Object.freeze({ DISPONIBLE: "disponible", NO_DISPONIBLE: "no_disponible", SIN_VERIFICAR: "sin_verificar" });

export class HealthMonitor extends Emisor {
  #api;
  #intervaloMs;
  #temporizador = null;
  #enCurso = false;
  estado = { api: ESTADO_API.COMPROBANDO, rds: ESTADO_RDS.SIN_VERIFICAR, detalle: "", ultima: null };

  constructor(api, intervaloMs) {
    super();
    this.#api = api;
    this.#intervaloMs = intervaloMs;
  }

  iniciar() {
    this.comprobar(true);
    this.#temporizador = setInterval(() => this.comprobar(false), this.#intervaloMs);
    window.addEventListener("online", () => this.comprobar(true));
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "visible") this.comprobar(false);
    });
  }

  detener() {
    clearInterval(this.#temporizador);
  }

  async comprobar(mostrarComprobando = true) {
    if (this.#enCurso) return;
    this.#enCurso = true;
    if (mostrarComprobando) this.#publicar({ ...this.estado, api: ESTADO_API.COMPROBANDO });
    try {
      const r = await this.#api.salud();
      this.#publicar({
        api: r.api ? ESTADO_API.DISPONIBLE : ESTADO_API.NO_DISPONIBLE,
        rds: r.rds ? ESTADO_RDS.DISPONIBLE : ESTADO_RDS.SIN_VERIFICAR,
        detalle: "",
        ultima: new Date(),
      });
    } catch (error) {
      if (error?.status === 503 && error.codigo === "base_de_datos_no_disponible") {
        this.#publicar({ api: ESTADO_API.DISPONIBLE, rds: ESTADO_RDS.NO_DISPONIBLE, detalle: error.message, ultima: new Date() });
      } else {
        this.#publicar({ api: ESTADO_API.NO_DISPONIBLE, rds: ESTADO_RDS.SIN_VERIFICAR, detalle: error?.message ?? "", ultima: new Date() });
      }
    } finally {
      this.#enCurso = false;
    }
  }

  #publicar(estado) {
    const cambio = estado.api !== this.estado.api || estado.rds !== this.estado.rds;
    this.estado = estado;
    this.emit("estado", { ...estado, cambio });
  }
}
