// Mensajes de acción y último evento WebSocket recibido (para correlacionar con un cliente WSS
// externo: tipo, vehículo, comando, código y marca temporal).
// En celular y tableta es un panel deslizable que se abre desde el encabezado.
import { $, crear, icono, horaLocal } from "../utils/dom.js";

const MAX_MENSAJES = 40;
const ICONOS = { info: "info-circle", ok: "check-circle", error: "exclamation-triangle", evento: "lightning-charge" };

export class Actividad {
  #panel;
  #lista;
  #evento;
  #boton;
  #fondo;
  #punto;

  constructor(panel, { boton, fondo, cerrar }) {
    this.#panel = panel;
    this.#lista = $("#mensajes", panel);
    this.#evento = {
      tipo: $("#ev-tipo", panel),
      comando: $("#ev-comando", panel),
      codigo: $("#ev-codigo", panel),
      marca: $("#ev-marca", panel),
    };
    this.#boton = boton;
    this.#fondo = fondo;
    this.#punto = boton.querySelector(".punto-nuevo");

    boton.addEventListener("click", () => (this.abierta ? this.cerrar() : this.abrir()));
    cerrar.addEventListener("click", () => this.cerrar());
    fondo.addEventListener("click", () => this.cerrar());
  }

  get abierta() {
    return this.#panel.classList.contains("abierta");
  }

  abrir() {
    this.#panel.classList.add("abierta");
    this.#fondo.hidden = false;
    this.#boton.setAttribute("aria-expanded", "true");
    this.#punto.hidden = true;
  }

  cerrar() {
    this.#panel.classList.remove("abierta");
    this.#fondo.hidden = true;
    this.#boton.setAttribute("aria-expanded", "false");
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
    if (!this.abierta) this.#punto.hidden = false;
  }

  mostrarEvento(e) {
    this.#evento.tipo.textContent = e.tipo;
    this.#evento.comando.textContent = e.comando ?? "—";
    this.#evento.codigo.textContent = e.codigo ?? "—";
    this.#evento.marca.textContent = e.marca_temporal ?? "—";
  }
}
