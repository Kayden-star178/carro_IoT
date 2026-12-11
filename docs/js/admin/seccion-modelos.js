// Modelos comerciales (p. ej. «Excavadora IoT», «Vehículo Batman IoT») y sus capacidades.
import { crear, icono } from "../utils/dom.js";
import { boton, chip, confirmar, formulario, tabla } from "./ui.js";

const TIPOS = [["MANTENER", "Mantener (mientras se presiona)"], ["PULSO", "Pulso (un toque)"], ["PARO", "Paro (DETENER)"]];
// Los navegadores evalúan "pattern" con la bandera v: dentro de [] hay que escapar "/" y "-".
const PATRON_IMAGEN = "^(assets/[\\w.\\/\\-]+|https://[\\w.\\/%\\-]+)$";

function miniatura(ruta) {
  // La CSP solo permite imágenes del propio sitio: las URL externas no se muestran.
  if (typeof ruta === "string" && ruta.startsWith("assets/")) {
    const img = crear("img", { clase: "miniatura", attrs: { src: `./${ruta}`, alt: "", width: "40", height: "40", loading: "lazy" } });
    img.addEventListener("error", () => img.replaceWith(crear("span", { clase: "miniatura" }, [icono("image")])));
    return img;
  }
  return crear("span", { clase: "miniatura" }, [icono("truck")]);
}

export class SeccionModelos {
  #api;
  #avisos;
  #lista;
  #detalle;
  #abierto = null;

  constructor(raiz, { api, avisos }) {
    this.#api = api;
    this.#avisos = avisos;
    this.#lista = crear("div");
    this.#detalle = crear("section", { clase: "detalle-admin", attrs: { "aria-live": "polite" } });
    raiz.replaceChildren(
      crear("div", { clase: "barra-seccion" }, [
        crear("h2", { texto: "Modelos" }),
        boton("Nuevo modelo", { icon: "plus-lg", clase: "btn-primary", alHacer: () => this.#crear() }),
      ]),
      crear("p", { clase: "small text-secondary", texto: "Las capacidades son la plantilla de comandos que reciben las unidades NUEVAS de cada modelo." }),
      this.#lista, this.#detalle,
    );
  }

  async cargar() {
    try {
      const modelos = await this.#api.get("/admin/modelos");
      tabla(this.#lista, [
        { titulo: "", valor: (m) => miniatura(m.imagen), clase: "col-mini" },
        { titulo: "Modelo", valor: (m) => m.nombre },
        { titulo: "Capacidades", valor: (m) => String(m.capacidades ?? 0), clase: "num" },
        { titulo: "Unidades", valor: (m) => String(m.unidades ?? 0), clase: "num" },
        { titulo: "En exhibición", valor: (m) => String(m.unidades_exhibicion ?? 0), clase: "num" },
        { titulo: "Estado", valor: (m) => chip(m.activo ? "Activo" : "Inactivo", m.activo ? "ok" : "mal") },
      ], modelos, { vacio: "Aún no hay modelos.", alElegir: (m) => this.abrir(m.id_modelo) });
      if (this.#abierto) await this.abrir(this.#abierto);
    } catch (e) {
      this.#avisos.mostrar(e.message, "error");
    }
  }

  async abrir(idModelo) {
    try {
      const m = await this.#api.get(`/admin/modelos/${idModelo}`);
      this.#abierto = idModelo;
      const caps = crear("div");
      tabla(caps, [
        { titulo: "Código", valor: (c) => String(c.codigo), clase: "num" },
        { titulo: "Comando", valor: (c) => c.nombre },
        { titulo: "Tipo", valor: (c) => chip(c.tipo, c.tipo === "PARO" ? "mal" : "neutro") },
        { titulo: "Duración máx.", valor: (c) => (c.tipo === "PARO" ? "—" : `${c.duracion_max_ms} ms`), clase: "num" },
        { titulo: "Invitados", valor: (c) => chip(c.permitido_invitado ? "Sí" : "No", c.permitido_invitado ? "ok" : "aviso") },
        { titulo: "", clase: "acciones", valor: (c) => crear("div", { clase: "d-flex gap-1" }, [
          boton("", { icon: "pencil", titulo: "Editar", alHacer: () => this.#capacidad(m, c) }),
          boton("", { icon: "trash", titulo: "Quitar", clase: "btn-outline-danger", alHacer: () => this.#quitar(m, c) }),
        ]) },
      ], m.capacidades, { vacio: "Sin capacidades: agrega al menos DETENER antes de registrar unidades." });

      this.#detalle.replaceChildren(
        crear("div", { clase: "barra-seccion" }, [
          crear("h3", {}, [miniatura(m.imagen), document.createTextNode(` ${m.nombre}`)]),
          crear("div", { clase: "d-flex gap-2 flex-wrap" }, [
            boton("Editar modelo", { icon: "pencil", alHacer: () => this.#editar(m) }),
            boton("Agregar capacidad", { icon: "plus-lg", clase: "btn-primary", alHacer: () => this.#capacidad(m) }),
            boton("", { icon: "x-lg", titulo: "Cerrar", alHacer: () => { this.#abierto = null; this.#detalle.replaceChildren(); } }),
          ]),
        ]),
        crear("p", { clase: "small text-secondary", texto: m.descripcion ?? "Sin descripción." }),
        caps,
      );
      this.#detalle.scrollIntoView({ behavior: "smooth", block: "nearest" });
    } catch (e) {
      this.#avisos.mostrar(e.message, "error");
    }
  }

  #camposModelo(m = {}) {
    return [
      { nombre: "nombre", etiqueta: "Nombre comercial", valor: m.nombre, requerido: true, minlength: 2, maxlength: 80, placeholder: "Vehículo Batman IoT" },
      { nombre: "descripcion", etiqueta: "Descripción", tipo: "textarea", valor: m.descripcion, maxlength: 500 },
      { nombre: "imagen", etiqueta: "Imagen", valor: m.imagen, maxlength: 255, pattern: PATRON_IMAGEN,
        placeholder: "assets/img/modelos/excavadora.svg", ayuda: "Ruta dentro de docs/ (assets/…). Opcional." },
    ];
  }

  async #crear() {
    const m = await formulario({ titulo: "Nuevo modelo", icon: "plus-lg", textoBoton: "Crear", campos: this.#camposModelo(),
      enviar: (d) => this.#api.post("/admin/modelos", d) });
    if (m) { this.#avisos.mostrar("Modelo creado. Ahora agrega sus capacidades."); this.#abierto = m.id_modelo; this.cargar(); }
  }

  async #editar(m) {
    const ok = await formulario({ titulo: `Editar · ${m.nombre}`,
      campos: [...this.#camposModelo(m), { nombre: "activo", etiqueta: "Modelo activo (se pueden registrar unidades)", tipo: "checkbox", valor: m.activo }],
      enviar: (d) => this.#api.post(`/admin/modelos/${m.id_modelo}/actualizar`, d) });
    if (ok) { this.#avisos.mostrar("Modelo actualizado."); this.cargar(); }
  }

  async #capacidad(m, c) {
    const ok = await formulario({
      titulo: c ? `Capacidad ${c.codigo} · ${c.nombre}` : `Nueva capacidad · ${m.nombre}`, icon: "sliders",
      nota: "El código es el que interpreta el firmware. Las unidades ya registradas conservan su catálogo.",
      campos: [
        { nombre: "codigo", etiqueta: "Código", tipo: "number", valor: c?.codigo, requerido: true, min: 0, max: 65535, step: 1 },
        { nombre: "nombre", etiqueta: "Nombre del comando", valor: c?.nombre, requerido: true, maxlength: 60, pattern: "^[A-Za-z][A-Za-z0-9_]*$", placeholder: "ADELANTE" },
        { nombre: "tipo", etiqueta: "Tipo", tipo: "select", valor: c?.tipo ?? "MANTENER", opciones: TIPOS },
        { nombre: "duracion_max_ms", etiqueta: "Duración máxima (ms)", tipo: "number", valor: c?.duracion_max_ms ?? 5000, min: 0, max: 60000, step: 100, ayuda: "PARO usa 0." },
        { nombre: "permitido_invitado", etiqueta: "Disponible para invitados", tipo: "checkbox", valor: c?.permitido_invitado ?? true },
      ],
      enviar: (d) => this.#api.post(`/admin/modelos/${m.id_modelo}/capacidades`,
        { ...d, duracion_max_ms: d.tipo === "PARO" ? 0 : d.duracion_max_ms }),
    });
    if (ok) { this.#avisos.mostrar("Capacidad guardada."); this.cargar(); }
  }

  async #quitar(m, c) {
    if (!await confirmar({ titulo: "Quitar capacidad", peligro: true, textoBoton: "Quitar",
      mensaje: `Se quitará ${c.nombre} (código ${c.codigo}) de la plantilla de ${m.nombre}. Las unidades existentes no cambian.` })) return;
    try {
      await this.#api.post(`/admin/modelos/${m.id_modelo}/capacidades/${c.codigo}/eliminar`);
      this.#avisos.mostrar("Capacidad quitada.");
      this.cargar();
    } catch (e) {
      this.#avisos.mostrar(e.message, "error");
    }
  }
}
