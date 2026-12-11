// Bitácora: quién hizo qué y cuándo. El backend nunca guarda contraseñas, tokens ni claves.
import { crear } from "../utils/dom.js";
import { chip, fechaHora, paginador, tabla } from "./ui.js";

const LIMITE = 25;
const RESULTADO = { OK: "ok", RECHAZADO: "aviso", ERROR: "mal" };

function resumen(detalle) {
  if (detalle === null || detalle === undefined) return "—";
  const texto = typeof detalle === "string" ? detalle : JSON.stringify(detalle);
  return texto.length > 120 ? `${texto.slice(0, 117)}…` : texto;
}

export class SeccionBitacora {
  #api;
  #avisos;
  #tabla;
  #pag;
  #accion;
  #recurso;
  #desde = 0;

  constructor(raiz, { api, avisos }) {
    this.#api = api;
    this.#avisos = avisos;
    this.#accion = crear("input", { clase: "form-control form-control-sm", attrs: { type: "search", placeholder: "Acción exacta (p. ej. LOGIN)", maxlength: "40", "aria-label": "Acción" } });
    this.#recurso = crear("select", { clase: "form-select form-select-sm", attrs: { "aria-label": "Recurso" } });
    for (const [v, t] of [["", "Todos los recursos"], ["sesion", "Sesiones"], ["usuario", "Cuentas"], ["modelo", "Modelos"], ["unidad", "Unidades"]]) {
      this.#recurso.append(crear("option", { texto: t, attrs: { value: v } }));
    }
    let espera;
    this.#accion.addEventListener("input", () => { clearTimeout(espera); espera = setTimeout(() => this.cargar(0), 400); });
    this.#recurso.addEventListener("change", () => this.cargar(0));
    this.#tabla = crear("div");
    this.#pag = crear("div");
    raiz.replaceChildren(
      crear("div", { clase: "barra-seccion" }, [crear("h2", { texto: "Bitácora" })]),
      crear("div", { clase: "filtros" }, [this.#accion, this.#recurso]),
      this.#tabla, this.#pag,
    );
  }

  async cargar(desde = this.#desde) {
    this.#desde = desde;
    try {
      const r = await this.#api.get("/admin/auditoria", {
        accion: this.#accion.value.trim().toUpperCase(), recurso: this.#recurso.value, limite: LIMITE, desde,
      });
      tabla(this.#tabla, [
        { titulo: "Fecha", valor: (e) => fechaHora(e.fecha) },
        { titulo: "Quién", valor: (e) => e.actor_email ?? (e.rol_actor === "SISTEMA" ? "Sistema" : `(${e.rol_actor.toLowerCase()})`) },
        { titulo: "Rol", valor: (e) => e.rol_actor },
        { titulo: "Acción", valor: (e) => e.accion, clase: "font-monospace" },
        { titulo: "Recurso", valor: (e) => (e.id_recurso ? `${e.recurso} #${e.id_recurso}` : e.recurso) },
        { titulo: "Resultado", valor: (e) => chip(e.resultado, RESULTADO[e.resultado] ?? "neutro") },
        { titulo: "Detalle", valor: (e) => crear("span", { clase: "detalle-json", texto: resumen(e.detalle), attrs: { title: resumen(e.detalle) } }) },
      ], r.elementos, { vacio: "Sin registros con ese filtro." });
      paginador(this.#pag, { total: r.total, limite: LIMITE, desde, alCambiar: (d) => this.cargar(d) });
    } catch (e) {
      this.#avisos.mostrar(e.message, "error");
    }
  }
}
