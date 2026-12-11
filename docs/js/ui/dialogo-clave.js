// Diálogo nativo para que el operador escriba su clave X-API-Key.
import { $ } from "../utils/dom.js";

export class DialogoClave {
  #dialogo;
  #formulario;
  #entrada;
  #error;
  #resolver = null;

  constructor(dialogo) {
    this.#dialogo = dialogo;
    this.#formulario = $("form", dialogo);
    this.#entrada = $("#clave-entrada", dialogo);
    this.#error = $("#clave-error", dialogo);

    this.#formulario.addEventListener("submit", (e) => {
      e.preventDefault();
      const valor = this.#entrada.value.trim();
      if (!valor) {
        this.#error.textContent = "Escribe la clave de operador.";
        this.#entrada.focus();
        return;
      }
      this.#cerrar(valor);
    });
    $("#clave-cancelar", dialogo).addEventListener("click", () => this.#cerrar(null));
    dialogo.addEventListener("cancel", (e) => {
      e.preventDefault();
      this.#cerrar(null);
    });
  }

  /** Abre el diálogo y resuelve con la clave escrita o null si se cancela. */
  pedir(mensaje = "") {
    if (this.#resolver) return Promise.resolve(null);
    this.#entrada.value = "";
    this.#error.textContent = mensaje;
    this.#dialogo.showModal();
    this.#entrada.focus();
    return new Promise((resolve) => {
      this.#resolver = resolve;
    });
  }

  #cerrar(valor) {
    this.#entrada.value = "";
    if (this.#dialogo.open) this.#dialogo.close();
    const resolver = this.#resolver;
    this.#resolver = null;
    resolver?.(valor);
  }
}
