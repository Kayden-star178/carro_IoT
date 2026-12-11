// Mensajes de acción para el operador y último evento WebSocket recibido (para correlacionar
// con un cliente WSS externo: tipo, vehículo, comando, código y marca temporal).
import { $, crear, icono, horaLocal } from "../utils/dom.js";

const MAX_MENSAJES = 40;
const ICONOS = { info: "info-circle", ok: "check-circle", error: "exclamation-triangle", evento: "lightning-charge" };

export class Actividad {
  #lista;
  #evento;

  constructor(raiz) {
    this.#lista = $("#mensajes", raiz);
    this.#evento = {
      tipo: $("#ev-tipo", raiz),
      comando: $("#ev-comando", raiz),
      codigo: $("#ev-codigo", raiz),
      marca: $("#ev-marca", raiz),
    };
  }

  /** tipo: info | ok | error | evento */
  agregar(texto, tipo = "info") {
    const item = crear("li", { clase: `mensaje mensaje-${tipo}` }, [
      icono(ICONOS[tipo] ?? ICONOS.info),
      crear("time", { texto: horaLocal() }),
      crear("span", { texto }),
    ]);
    this.#lista.prepend(item);
    while (this.#lista.children.length > MAX_MENSAJES) this.#lista.lastElementChild.remove();
  }

  mostrarEvento(e) {
    this.#evento.tipo.textContent = e.tipo;
    this.#evento.comando.textContent = e.comando ?? "—";
    this.#evento.codigo.textContent = e.codigo ?? "—";
    this.#evento.marca.textContent = e.marca_temporal ?? "—";
  }
}
