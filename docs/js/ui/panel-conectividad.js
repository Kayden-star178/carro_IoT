// Panel de tres indicadores independientes: WebSocket WSS, servidor AWS (21 APIs) y Amazon RDS.
// Cada estado usa texto + icono + color (no solo color).
import { ESTADO_WS } from "../ws/socket-client.js";
import { ESTADO_API, ESTADO_RDS } from "../domain/health-monitor.js";
import { $, horaLocal } from "../utils/dom.js";

const VISTA_WS = {
  [ESTADO_WS.EN_LINEA]: { texto: "En línea", clase: "ok", icono: "broadcast" },
  [ESTADO_WS.CONECTANDO]: { texto: "Conectando…", clase: "pendiente", icono: "arrow-repeat" },
  [ESTADO_WS.RECONECTANDO]: { texto: "Reconectando…", clase: "pendiente", icono: "arrow-repeat" },
  [ESTADO_WS.DESCONECTADO]: { texto: "Desconectado", clase: "mal", icono: "x-octagon" },
};
const VISTA_API = {
  [ESTADO_API.DISPONIBLE]: { texto: "Disponible", clase: "ok", icono: "cloud-check" },
  [ESTADO_API.COMPROBANDO]: { texto: "Comprobando…", clase: "pendiente", icono: "hourglass-split" },
  [ESTADO_API.NO_DISPONIBLE]: { texto: "No disponible", clase: "mal", icono: "cloud-slash" },
};
const VISTA_RDS = {
  [ESTADO_RDS.DISPONIBLE]: { texto: "Disponible", clase: "ok", icono: "database-check" },
  [ESTADO_RDS.NO_DISPONIBLE]: { texto: "No disponible", clase: "mal", icono: "database-x" },
  [ESTADO_RDS.SIN_VERIFICAR]: { texto: "Sin verificar", clase: "neutro", icono: "database-dash" },
};

export class PanelConectividad {
  #ws;
  #api;
  #rds;

  constructor(raiz) {
    this.#ws = this.#indicador(raiz, "ws");
    this.#api = this.#indicador(raiz, "api");
    this.#rds = this.#indicador(raiz, "rds");
  }

  setWebSocket({ estado, reintentoEnMs }) {
    const detalle = estado === ESTADO_WS.DESCONECTADO && reintentoEnMs
      ? `Reintento en ${Math.round(reintentoEnMs / 1000)} s`
      : estado === ESTADO_WS.EN_LINEA ? `Desde ${horaLocal()}` : "";
    this.#pintar(this.#ws, VISTA_WS[estado], detalle);
  }

  setSalud({ api, rds, ultima }) {
    const hora = ultima ? `Comprobado ${horaLocal(ultima)}` : "";
    this.#pintar(this.#api, VISTA_API[api], hora);
    const detalleRds = rds === ESTADO_RDS.SIN_VERIFICAR ? "Sin diagnóstico del backend" : hora;
    this.#pintar(this.#rds, VISTA_RDS[rds], detalleRds);
  }

  #indicador(raiz, clave) {
    const caja = $(`[data-indicador="${clave}"]`, raiz);
    return { caja, icono: $(".indicador-icono i", caja), estado: $(".indicador-estado", caja), detalle: $(".indicador-detalle", caja) };
  }

  #pintar(ind, vista, detalle) {
    ind.caja.dataset.estado = vista.clase;
    ind.icono.className = `bi bi-${vista.icono}`;
    ind.estado.textContent = vista.texto;
    ind.detalle.textContent = detalle;
  }
}
