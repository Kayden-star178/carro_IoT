// Botones generados desde el catálogo real del vehículo.
// - Interruptores (luz, sonido): una pulsación enciende, la siguiente apaga (aria-pressed).
// - Pulsación simple: el resto de comandos.
// Estados visuales: normal, presionado (:active), enviando, aceptado, error, deshabilitado.
import { Catalogo } from "../domain/catalogo.js";
import { crear, icono } from "../utils/dom.js";

const DURACION_ESTADO_MS = 1200;
const ETIQUETA_ESTADO = { enviando: "Enviando", aceptado: "Aceptado", error: "Error", en_cola: "En cola" };

export class BotonesComando {
  #contenedor;
  #botones = new Map();        // codigo -> <button> (pulsación simple)
  #interruptores = new Map();  // clave -> {boton, def, encendido, ocupado}
  #temporizadores = new Map();
  #habilitado = false;

  constructor(contenedor) {
    this.#contenedor = contenedor;
  }

  /**
   * @param {Array} interruptores  catalogo.interruptores()
   * @param {Array} comandos       catalogo.secundarios()
   * @param {{alPulsar: (codigo:number)=>void, alAlternar: (clave:string)=>void}} acciones
   */
  renderizar(interruptores, comandos, { alPulsar, alAlternar }) {
    this.#contenedor.replaceChildren();
    this.#botones.clear();
    this.#interruptores.clear();

    for (const def of interruptores) {
      const boton = crear("button", {
        clase: "btn-comando btn-interruptor",
        attrs: { type: "button", "aria-pressed": "false", "data-interruptor": def.clave },
      }, [
        icono(def.iconoApagado),
        crear("span", { clase: "btn-comando-texto", texto: def.etiqueta }),
        crear("span", { clase: "btn-interruptor-estado", texto: "Apagado" }),
      ]);
      boton.addEventListener("click", () => alAlternar(def.clave));
      this.#interruptores.set(def.clave, { boton, def, encendido: false, ocupado: false });
      this.#contenedor.append(boton);
    }

    for (const c of comandos) {
      const boton = crear("button", {
        clase: "btn-comando",
        attrs: { type: "button", "data-codigo": String(c.codigo), title: c.descripcion ?? c.nombre },
      }, [
        icono(Catalogo.icono(c.nombre)),
        crear("span", { clase: "btn-comando-texto", texto: Catalogo.etiqueta(c.nombre) }),
        crear("span", { clase: "visually-hidden btn-comando-estado", attrs: { "aria-live": "polite" } }),
      ]);
      boton.addEventListener("click", () => alPulsar(c.codigo));
      this.#botones.set(c.codigo, boton);
      this.#contenedor.append(boton);
    }

    if (this.#contenedor.children.length === 0) {
      this.#contenedor.append(crear("p", { clase: "text-secondary small mb-0", texto: "Sin acciones adicionales." }));
    }
    this.setHabilitado(this.#habilitado);
  }

  setHabilitado(habilitado) {
    this.#habilitado = habilitado;
    for (const boton of this.#botones.values()) boton.disabled = !habilitado;
    for (const i of this.#interruptores.values()) i.boton.disabled = !habilitado || i.ocupado;
  }

  /** Estado de envío de un botón de pulsación simple. */
  marcar(codigo, estado) {
    const boton = this.#botones.get(codigo);
    if (boton) this.#pintarEstado(codigo, boton, estado);
  }

  estaEncendido(clave) {
    return this.#interruptores.get(clave)?.encendido ?? false;
  }

  /** Mientras hay un envío del interruptor en curso no se acepta otra pulsación. */
  marcarInterruptor(clave, estado) {
    const i = this.#interruptores.get(clave);
    if (!i) return;
    i.ocupado = estado === "enviando" || estado === "en_cola";
    i.boton.disabled = !this.#habilitado || i.ocupado;
    this.#pintarEstado(`i-${clave}`, i.boton, estado);
  }

  setInterruptor(clave, encendido) {
    const i = this.#interruptores.get(clave);
    if (!i) return;
    i.encendido = encendido;
    i.boton.setAttribute("aria-pressed", String(encendido));
    i.boton.querySelector("i").className = `bi bi-${encendido ? i.def.icono : i.def.iconoApagado}`;
    i.boton.querySelector(".btn-interruptor-estado").textContent = encendido ? "Encendido" : "Apagado";
  }

  #pintarEstado(llave, boton, estado) {
    clearTimeout(this.#temporizadores.get(llave));
    boton.dataset.estado = estado;
    const lector = boton.querySelector(".btn-comando-estado");
    if (lector) lector.textContent = ETIQUETA_ESTADO[estado] ?? "";
    if (estado === "aceptado" || estado === "error" || estado === "rechazado") {
      this.#temporizadores.set(llave, setTimeout(() => delete boton.dataset.estado, DURACION_ESTADO_MS));
    }
  }
}
