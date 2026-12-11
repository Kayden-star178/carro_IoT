// Botones secundarios generados desde el catálogo real del vehículo.
// Estados visuales: normal, presionado (:active), enviando, aceptado, error, deshabilitado.
import { Catalogo } from "../domain/catalogo.js";
import { crear, icono } from "../utils/dom.js";

const DURACION_ESTADO_MS = 1200;

export class BotonesComando {
  #contenedor;
  #botones = new Map();      // codigo -> <button>
  #temporizadores = new Map();

  constructor(contenedor) {
    this.#contenedor = contenedor;
  }

  /** @param {Array<{codigo:number, nombre:string, descripcion:string|null}>} comandos */
  renderizar(comandos, alPulsar) {
    this.#contenedor.replaceChildren();
    this.#botones.clear();
    if (comandos.length === 0) {
      this.#contenedor.append(crear("p", { clase: "text-secondary small mb-0", texto: "Este vehículo no tiene acciones adicionales." }));
      return;
    }
    for (const c of comandos) {
      const boton = crear("button", {
        clase: "btn-comando",
        attrs: { type: "button", "data-codigo": String(c.codigo), title: c.descripcion ?? c.nombre },
      }, [
        icono(Catalogo.icono(c.nombre)),
        crear("span", { clase: "btn-comando-texto", texto: Catalogo.etiqueta(c.nombre) }),
        crear("span", { clase: "btn-comando-estado visually-hidden", attrs: { "aria-live": "polite" } }),
      ]);
      boton.addEventListener("click", () => alPulsar(c.codigo));
      this.#botones.set(c.codigo, boton);
      this.#contenedor.append(boton);
    }
  }

  setHabilitado(habilitado) {
    for (const boton of this.#botones.values()) boton.disabled = !habilitado;
  }

  /** estado: enviando | aceptado | error | en_cola */
  marcar(codigo, estado) {
    const boton = this.#botones.get(codigo);
    if (!boton) return;
    clearTimeout(this.#temporizadores.get(codigo));
    boton.dataset.estado = estado;
    boton.querySelector(".btn-comando-estado").textContent =
      { enviando: "Enviando", aceptado: "Aceptado", error: "Error", en_cola: "En cola" }[estado] ?? "";
    if (estado === "aceptado" || estado === "error") {
      this.#temporizadores.set(codigo, setTimeout(() => delete boton.dataset.estado, DURACION_ESTADO_MS));
    }
  }
}
