// Joystick circular táctil con Pointer Events (mouse, dedo, lápiz) y teclado (flechas).
// Emite "direccion" SOLO cuando la dirección cambia (arriba/abajo/izquierda/derecha/null),
// nunca por cada píxel. Al soltar, cancelar o perder el puntero vuelve al centro y emite null.
import { Emisor } from "../utils/emisor.js";

const TECLAS = { ArrowUp: "arriba", ArrowDown: "abajo", ArrowLeft: "izquierda", ArrowRight: "derecha" };
const ETIQUETAS = { arriba: "Adelante", abajo: "Atrás", izquierda: "Girar izquierda", derecha: "Girar derecha" };

export class Joystick extends Emisor {
  #base;
  #perilla;
  #zonaNeutra;
  #histeresis;
  #punteroId = null;
  #direccion = null;
  #disponibles = new Set();
  #habilitado = false;
  #cuadro = 0;
  #posicion = { x: 0, y: 0 };

  constructor(base, { zonaNeutra, histeresis }) {
    super();
    this.#base = base;
    this.#perilla = base.querySelector(".joystick-perilla");
    this.#zonaNeutra = zonaNeutra;
    this.#histeresis = histeresis;

    base.addEventListener("pointerdown", (e) => this.#alPresionar(e));
    base.addEventListener("pointermove", (e) => this.#alMover(e));
    base.addEventListener("pointerup", (e) => this.#alSoltar(e));
    base.addEventListener("pointercancel", (e) => this.#alSoltar(e));
    base.addEventListener("lostpointercapture", (e) => this.#alSoltar(e));
    base.addEventListener("keydown", (e) => this.#alTeclaAbajo(e));
    base.addEventListener("keyup", (e) => this.#alTeclaArriba(e));
    base.addEventListener("blur", () => this.#soltar());
    base.addEventListener("contextmenu", (e) => e.preventDefault());
  }

  get direccion() {
    return this.#direccion;
  }

  setHabilitado(habilitado) {
    this.#habilitado = habilitado;
    this.#base.classList.toggle("deshabilitado", !habilitado);
    this.#base.setAttribute("aria-disabled", String(!habilitado));
    if (!habilitado) this.#soltar();
  }

  setDireccionesDisponibles(direcciones) {
    this.#disponibles = new Set(direcciones);
    for (const flecha of this.#base.querySelectorAll("[data-direccion]")) {
      flecha.classList.toggle("no-disponible", !this.#disponibles.has(flecha.dataset.direccion));
    }
  }

  // ---------------- puntero ----------------
  #alPresionar(e) {
    if (!this.#habilitado || this.#punteroId !== null) return;
    e.preventDefault();
    this.#punteroId = e.pointerId;
    this.#base.setPointerCapture(e.pointerId);
    this.#base.classList.add("activo");
    this.#alMover(e);
  }

  #alMover(e) {
    if (e.pointerId !== this.#punteroId) return;
    const r = this.#base.getBoundingClientRect();
    const radio = r.width / 2;
    let dx = (e.clientX - (r.left + radio)) / radio;
    let dy = (e.clientY - (r.top + radio)) / radio;
    const magnitud = Math.hypot(dx, dy);
    if (magnitud > 1) {
      dx /= magnitud;
      dy /= magnitud;
    }
    this.#moverPerilla(dx, dy);
    this.#fijarDireccion(this.#calcularDireccion(dx, dy, Math.min(magnitud, 1)));
  }

  #alSoltar(e) {
    if (e.pointerId !== this.#punteroId) return;
    this.#soltar();
  }

  #soltar() {
    if (this.#punteroId !== null && this.#base.hasPointerCapture?.(this.#punteroId)) {
      this.#base.releasePointerCapture(this.#punteroId);
    }
    this.#punteroId = null;
    this.#base.classList.remove("activo");
    this.#moverPerilla(0, 0);
    this.#fijarDireccion(null);
  }

  #calcularDireccion(dx, dy, magnitud) {
    if (magnitud < this.#zonaNeutra) return null;
    const ejeX = Math.abs(dx) >= Math.abs(dy);
    let candidata = ejeX ? (dx > 0 ? "derecha" : "izquierda") : dy < 0 ? "arriba" : "abajo";

    // Histéresis: en la diagonal no se cambia de eje hasta superar el margen.
    const actual = this.#direccion;
    if (actual && candidata !== actual) {
      const actualEsX = actual === "izquierda" || actual === "derecha";
      const ventaja = actualEsX ? Math.abs(dy) - Math.abs(dx) : Math.abs(dx) - Math.abs(dy);
      const mismoEje = actualEsX === ejeX;
      if (!mismoEje && ventaja < this.#histeresis) candidata = actual;
    }
    return this.#disponibles.has(candidata) ? candidata : null;
  }

  // ---------------- teclado ----------------
  #alTeclaAbajo(e) {
    const direccion = TECLAS[e.key];
    if (!direccion || !this.#habilitado) return;
    e.preventDefault();
    if (e.repeat) return;
    if (!this.#disponibles.has(direccion)) return;
    const v = { arriba: [0, -1], abajo: [0, 1], izquierda: [-1, 0], derecha: [1, 0] }[direccion];
    this.#base.classList.add("activo");
    this.#moverPerilla(v[0] * 0.8, v[1] * 0.8);
    this.#fijarDireccion(direccion);
  }

  #alTeclaArriba(e) {
    if (TECLAS[e.key] && TECLAS[e.key] === this.#direccion) this.#soltar();
  }

  // ---------------- salida ----------------
  #fijarDireccion(direccion) {
    if (direccion === this.#direccion) return;
    this.#direccion = direccion;
    this.#base.dataset.direccion = direccion ?? "neutral";
    this.#base.setAttribute("aria-valuetext", direccion ? ETIQUETAS[direccion] : "Neutral");
    for (const flecha of this.#base.querySelectorAll("[data-direccion]")) {
      flecha.classList.toggle("encendida", flecha.dataset.direccion === direccion);
    }
    this.emit("direccion", direccion);
  }

  #moverPerilla(x, y) {
    this.#posicion = { x, y };
    if (this.#cuadro) return;
    this.#cuadro = requestAnimationFrame(() => {
      this.#cuadro = 0;
      const desplazamiento = 65;  // % del tamaño de la perilla (recorrido hasta el borde)
      this.#perilla.style.transform =
        `translate(calc(-50% + ${this.#posicion.x * desplazamiento}%), calc(-50% + ${this.#posicion.y * desplazamiento}%))`;
    });
  }
}
