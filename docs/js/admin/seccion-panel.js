// Panel: indicadores reales de RDS (sp_dashboard) más clientes WSS y DEMO en ejecución.
import { crear, icono } from "../utils/dom.js";
import { horaLocal } from "../utils/dom.js";

const TARJETAS = [
  ["unidades", "Unidades", "cpu"],
  ["unidades_asignadas", "Asignadas a clientes", "person-check"],
  ["unidades_disponibles", "Disponibles", "box-seam"],
  ["unidades_exhibicion", "En exhibición", "shop-window"],
  ["unidades_inactivas", "Inactivas", "slash-circle"],
  ["clientes", "Clientes", "people"],
  ["modelos_activos", "Modelos activos", "diagram-3"],
  ["invitados_activos", "Invitados ahora", "person-badge"],
  ["clientes_websocket", "Conexiones WSS", "broadcast"],
  ["demos_en_ejecucion", "DEMO en ejecución", "play-circle"],
  ["demos_fabrica", "DEMO de fábrica", "collection-play"],
  ["movimientos_registrados", "Movimientos en historial", "clock-history"],
];

export class SeccionPanel {
  #api;
  #avisos;
  #raiz;
  #rejilla;
  #pie;

  constructor(raiz, { api, avisos }) {
    this.#api = api;
    this.#avisos = avisos;
    this.#raiz = raiz;
    const actualizar = crear("button", { clase: "btn btn-sm btn-outline-light", attrs: { type: "button" } },
      [icono("arrow-clockwise"), document.createTextNode(" Actualizar")]);
    actualizar.addEventListener("click", () => this.cargar());
    this.#rejilla = crear("div", { clase: "rejilla-indicadores", attrs: { "aria-live": "polite" } });
    this.#pie = crear("p", { clase: "small text-secondary mt-2" });
    raiz.replaceChildren(
      crear("div", { clase: "barra-seccion" }, [crear("h2", { texto: "Panel" }), actualizar]),
      this.#rejilla, this.#pie,
    );
  }

  async cargar() {
    this.#raiz.setAttribute("aria-busy", "true");
    try {
      const d = await this.#api.get("/admin/dashboard");
      this.#rejilla.replaceChildren(...TARJETAS.map(([clave, titulo, icon]) =>
        crear("div", { clase: "indicador-admin" }, [
          crear("span", { clase: "indicador-admin-icono" }, [icono(icon)]),
          crear("strong", { texto: Number.isInteger(d?.[clave]) ? d[clave].toLocaleString("es-MX") : "—" }),
          crear("span", { texto: titulo }),
        ])));
      this.#pie.textContent = `Datos de Amazon RDS y del servidor · actualizado a las ${horaLocal()}`;
    } catch (e) {
      this.#avisos.mostrar(e.message, "error");
    } finally {
      this.#raiz.removeAttribute("aria-busy");
    }
  }
}
