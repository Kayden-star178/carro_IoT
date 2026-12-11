// Navegación entre vistas (CONTROL / MONITOREO) con el hash de la URL (#control, #monitoreo).
// Funciona en la subruta de GitHub Pages porque no cambia la ruta, solo el fragmento.
import { Emisor } from "../utils/emisor.js";

export class Navegacion extends Emisor {
  #vistas;      // nombre -> elemento
  #enlaces;     // [<a data-vista>]
  #titulos;
  #actual = null;

  /**
   * @param {{vistas: Record<string, HTMLElement>, enlaces: NodeListOf<HTMLAnchorElement>, titulos: Record<string,string>, inicial: string}} opciones
   */
  constructor({ vistas, enlaces, titulos, inicial }) {
    super();
    this.#vistas = vistas;
    this.#enlaces = [...enlaces];
    this.#titulos = titulos;
    window.addEventListener("hashchange", () => this.#irDesdeHash(inicial));
    this.#irDesdeHash(inicial);
  }

  get actual() {
    return this.#actual;
  }

  ir(nombre) {
    if (location.hash !== `#${nombre}`) location.hash = nombre;   // dispara hashchange
    else this.#mostrar(nombre);
  }

  #irDesdeHash(inicial) {
    const nombre = location.hash.slice(1);
    // Un fragmento que no es vista (p. ej. "#principal" del enlace de salto) no cambia de vista.
    this.#mostrar(this.#vistas[nombre] ? nombre : (this.#actual ?? inicial));
  }

  #mostrar(nombre) {
    if (nombre === this.#actual) return;
    const anterior = this.#actual;
    this.#actual = nombre;
    for (const [clave, vista] of Object.entries(this.#vistas)) vista.hidden = clave !== nombre;
    for (const enlace of this.#enlaces) {
      const activo = enlace.dataset.vista === nombre;
      enlace.classList.toggle("activo", activo);
      if (activo) enlace.setAttribute("aria-current", "page");
      else enlace.removeAttribute("aria-current");
    }
    document.body.dataset.vista = nombre;
    document.title = this.#titulos[nombre] ?? document.title;
    this.emit("cambio", { nombre, anterior });
  }
}
