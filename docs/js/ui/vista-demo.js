// Selector, inicio, cancelación y avance de las DEMO existentes (sin CRUD).
import { $, crear } from "../utils/dom.js";

export class VistaDemo {
  #select;
  #btnIniciar;
  #btnCancelar;
  #barra;
  #barraRelleno;
  #estado;
  #hayDemos = false;
  #ocupado = false;
  #enEjecucion = false;
  #habilitado = false;

  constructor(raiz, { alIniciar, alCancelar }) {
    this.#select = $("#demo-select", raiz);
    this.#btnIniciar = $("#btn-demo-iniciar", raiz);
    this.#btnCancelar = $("#btn-demo-cancelar", raiz);
    this.#barra = $(".progress", raiz);
    this.#barraRelleno = $(".progress-bar", raiz);
    this.#estado = $("#demo-estado", raiz);

    this.#btnIniciar.addEventListener("click", () => {
      const id = Number.parseInt(this.#select.value, 10);
      if (Number.isInteger(id)) alIniciar(id);
    });
    this.#btnCancelar.addEventListener("click", () => alCancelar());
    this.#select.addEventListener("change", () => this.#refrescar());
  }

  renderizarLista(demos) {
    this.#select.replaceChildren();
    const activas = demos.filter((d) => d.activo);
    this.#hayDemos = activas.length > 0;
    if (!this.#hayDemos) {
      this.#select.append(crear("option", { texto: "Sin DEMO disponibles", attrs: { value: "" } }));
    }
    for (const d of demos) {
      const opcion = crear("option", {
        texto: `${d.nombre}${d.tipo === "PRIVADA" ? " · mía" : ""}${d.activo ? "" : " (inactiva)"}`,
        attrs: { value: String(d.id_demo) },
      });
      if (!d.activo) opcion.disabled = true;
      this.#select.append(opcion);
    }
    const primera = activas[0];
    if (primera) this.#select.value = String(primera.id_demo);
    this.#refrescar();
  }

  setHabilitado(habilitado) {
    this.#habilitado = habilitado;
    this.#refrescar();
  }

  setOcupado(ocupado) {
    this.#ocupado = ocupado;
    this.#refrescar();
  }

  mostrarEstado(e) {
    this.#enEjecucion = e.enEjecucion;
    const porcentaje = e.total > 0 ? Math.round((e.indice / e.total) * 100) : 0;
    this.#barraRelleno.style.width = `${e.enEjecucion ? porcentaje : e.fin === "demo_fin" ? 100 : 0}%`;
    this.#barra.setAttribute("aria-valuenow", String(porcentaje));
    this.#barra.classList.toggle("activa", e.enEjecucion);

    if (e.enEjecucion) {
      const paso = e.indice > 0 ? `Paso ${e.indice} de ${e.total}${e.comando ? ` · ${e.comando}` : ""}` : "Iniciando…";
      this.#estado.textContent = `${e.nombre ?? "DEMO"} — ${paso}`;
    } else if (e.fin) {
      const textos = { demo_fin: "DEMO finalizada.", demo_cancelada: "DEMO cancelada.", demo_error: "La DEMO se detuvo por un error." };
      this.#estado.textContent = textos[e.fin] ?? "Sin DEMO en ejecución.";
    } else {
      this.#estado.textContent = "Sin DEMO en ejecución.";
    }
    this.#refrescar();
  }

  #refrescar() {
    const seleccion = Number.isInteger(Number.parseInt(this.#select.value, 10));
    this.#select.disabled = !this.#habilitado || this.#enEjecucion || !this.#hayDemos;
    this.#btnIniciar.disabled = !this.#habilitado || this.#enEjecucion || this.#ocupado || !seleccion;
    this.#btnCancelar.disabled = !this.#habilitado || !this.#enEjecucion || this.#ocupado;
  }
}
