// Vista DEMO: lista de DEMO de la unidad y editor de pasos.
// Comprador: crea y edita SUS DEMO privadas; las de fábrica son de solo lectura (se pueden probar).
// Administrador: edita las DEMO de fábrica. Los límites (duración máxima por comando, 50 pasos,
// 20 DEMO propias) los aplica el servidor; aquí se muestran sus mensajes.
import { Emisor } from "../utils/emisor.js";
import { crear, icono, $ } from "../utils/dom.js";
import { Avisos, boton, chip, confirmar, formulario, tabla } from "../admin/ui.js";

const segundos = (ms) => `${(ms / 1000).toLocaleString("es-MX", { maximumFractionDigits: 1 })} s`;

export class VistaDemos extends Emisor {
  #api;
  #rol;
  #lista;
  #editor;
  #avisos;
  #comandos = [];
  #demos = [];
  #elegida = null;
  #cargada = false;

  constructor(raiz, { api, rol }) {
    super();
    this.#api = api;
    this.#rol = rol;
    this.#lista = $("#demos-lista", raiz);
    this.#editor = $("#demo-editor", raiz);
    this.#avisos = new Avisos($("#avisos"));
    const nueva = $("#btn-demo-nueva", raiz);
    nueva.lastChild.textContent = rol === "ADMIN" ? " Nueva DEMO de fábrica" : " Nueva DEMO";
    nueva.addEventListener("click", () => this.#crear());
  }

  async activar() {
    try {
      if (!this.#cargada) {
        this.#comandos = (await this.#api.comandos()).filter((c) => c.activo);
        this.#cargada = true;
      }
      await this.#recargar();
    } catch (e) {
      this.#avisos.mostrar(e.message, "error");
    }
  }

  async #recargar() {
    this.#demos = await this.#api.demos();
    this.#dibujarLista();
    const sigue = this.#demos.find((d) => d.id_demo === this.#elegida);
    if (sigue) await this.#abrir(sigue);
    else this.#editor.replaceChildren(crear("p", { clase: "demo-vacio", texto: this.#demos.length
      ? "Elige una DEMO para ver sus pasos."
      : "Esta unidad aún no tiene DEMO. Crea la primera con «Nueva DEMO»." }));
  }

  #dibujarLista() {
    this.#lista.replaceChildren(...this.#demos.map((d) => {
      const item = crear("button", { clase: "demo-item", attrs: { type: "button", "aria-pressed": String(d.id_demo === this.#elegida) } }, [
        crear("span", { clase: "demo-item-nombre", texto: d.nombre }),
        crear("span", { clase: "demo-item-chips" }, [
          chip(d.tipo === "PRIVADA" ? "Mía" : "De fábrica", d.tipo === "PRIVADA" ? "info" : "neutro"),
          ...(d.activo ? [] : [chip("Inactiva", "aviso")]),
        ]),
      ]);
      item.addEventListener("click", () => this.#abrir(d));
      return crear("li", {}, [item]);
    }));
  }

  async #abrir(d) {
    this.#elegida = d.id_demo;
    for (const b of this.#lista.querySelectorAll(".demo-item")) b.setAttribute("aria-pressed", "false");
    this.#lista.querySelectorAll(".demo-item")[this.#demos.indexOf(d)]?.setAttribute("aria-pressed", "true");
    let pasos;
    try {
      pasos = await this.#api.pasosDemo(d.id_demo);
    } catch (e) {
      this.#avisos.mostrar(e.message, "error");
      return;
    }
    const total = pasos.reduce((t, p) => t + p.duracion_ms + p.pausa_ms, 0);
    const acciones = [boton("Probar", { icon: "play-fill", clase: "btn-success", alHacer: () => this.#probar(d, pasos) })];
    if (d.editable) {
      acciones.push(
        boton("Agregar paso", { icon: "plus-lg", clase: "btn-primary", alHacer: () => this.#paso(d, pasos) }),
        boton("Editar", { icon: "pencil", alHacer: () => this.#editarDemo(d) }),
        boton("", { icon: "trash", clase: "btn-outline-danger", titulo: "Eliminar DEMO", alHacer: () => this.#eliminar(d) }),
      );
    }
    const contenedorPasos = crear("div");
    tabla(contenedorPasos, [
      { titulo: "#", valor: (p) => String(pasos.indexOf(p) + 1), clase: "num" },
      { titulo: "Comando", valor: (p) => p.comando ?? "—" },
      { titulo: "Duración", valor: (p) => `${p.duracion_ms} ms`, clase: "num" },
      { titulo: "Pausa", valor: (p) => `${p.pausa_ms} ms`, clase: "num" },
      ...(d.editable ? [{ titulo: "", clase: "acciones", valor: (p) => {
        const i = pasos.indexOf(p);
        const subir = boton("", { icon: "arrow-up", titulo: "Subir", alHacer: () => this.#mover(d, pasos, i, i - 1) });
        const bajar = boton("", { icon: "arrow-down", titulo: "Bajar", alHacer: () => this.#mover(d, pasos, i, i + 1) });
        subir.disabled = i === 0;
        bajar.disabled = i === pasos.length - 1;
        return crear("div", { clase: "d-flex gap-1" }, [subir, bajar,
          boton("", { icon: "pencil", titulo: "Editar paso", alHacer: () => this.#paso(d, pasos, p) }),
          boton("", { icon: "x-lg", titulo: "Quitar paso", clase: "btn-outline-danger", alHacer: () => this.#quitarPaso(d, p) })]);
      } }] : []),
    ], pasos, { vacio: d.editable ? "Sin pasos. Agrega el primero." : "Sin pasos." });

    this.#editor.replaceChildren(
      crear("div", { clase: "demo-editor-cabecera" }, [
        crear("div", {}, [
          crear("h3", { texto: d.nombre }),
          crear("p", { clase: "demo-meta", texto: `${pasos.length} paso(s) · ${segundos(total)}${d.descripcion ? ` · ${d.descripcion}` : ""}` }),
        ]),
        crear("div", { clase: "demo-acciones" }, acciones),
      ]),
      ...(d.editable ? [] : [crear("p", { clase: "demo-nota" }, [icono("lock"),
        document.createTextNode(" DEMO de fábrica: solo lectura. Puedes probarla o crear la tuya con «Nueva DEMO».")])]),
      contenedorPasos,
    );
  }

  #avisarCambio() {
    this.emit("cambio");
  }

  async #crear() {
    const d = await formulario({
      titulo: this.#rol === "ADMIN" ? "Nueva DEMO de fábrica" : "Nueva DEMO", icon: "collection-play", textoBoton: "Crear",
      nota: this.#rol === "ADMIN" ? "La verán todos los que puedan usar esta unidad." : "Solo tú la verás y podrás ejecutarla.",
      campos: [
        { nombre: "nombre", etiqueta: "Nombre", requerido: true, maxlength: 80, placeholder: "Mi rutina" },
        { nombre: "descripcion", etiqueta: "Descripción", tipo: "textarea", maxlength: 255 },
      ],
      enviar: (v) => this.#api.crearDemo(v.nombre, v.descripcion),
    });
    if (!d) return;
    this.#elegida = d.id_demo;
    this.#avisos.mostrar("DEMO creada. Agrega sus pasos.");
    await this.#recargar();
    this.#avisarCambio();
  }

  async #editarDemo(d) {
    const ok = await formulario({
      titulo: `Editar · ${d.nombre}`,
      campos: [
        { nombre: "nombre", etiqueta: "Nombre", valor: d.nombre, requerido: true, maxlength: 80 },
        { nombre: "descripcion", etiqueta: "Descripción", tipo: "textarea", valor: d.descripcion, maxlength: 255 },
        { nombre: "activo", etiqueta: "Activa (aparece en Control)", tipo: "checkbox", valor: d.activo },
      ],
      enviar: (v) => this.#api.actualizarDemo(d.id_demo, v),
    });
    if (ok) { await this.#recargar(); this.#avisarCambio(); }
  }

  async #eliminar(d) {
    const ok = await confirmar({ titulo: "Eliminar DEMO", peligro: true, textoBoton: "Eliminar",
      mensaje: `«${d.nombre}» dejará de aparecer en tu lista y no se podrá ejecutar.` });
    if (!ok) return;
    await this.#ejecutar(() => this.#api.eliminarDemo(d.id_demo), "DEMO eliminada.");
    this.#elegida = null;
    await this.#recargar();
    this.#avisarCambio();
  }

  async #paso(d, pasos, p) {
    const opciones = this.#comandos.map((c) => [c.id_comando, `${c.nombre} (${c.codigo})`]);
    const ok = await formulario({
      titulo: p ? `Editar paso ${pasos.indexOf(p) + 1}` : "Agregar paso", icon: "list-ol", textoBoton: p ? "Guardar" : "Agregar",
      nota: "Cada comando tiene una duración máxima definida por el modelo; si la superas, el servidor te lo indicará.",
      campos: [
        { nombre: "id_comando", etiqueta: "Comando", tipo: "select", valor: p?.id_comando ?? opciones[0]?.[0], opciones },
        { nombre: "duracion_ms", etiqueta: "Duración (ms)", tipo: "number", valor: p?.duracion_ms ?? 1000, requerido: true, min: 1, max: 60000, step: 1 },
        { nombre: "pausa_ms", etiqueta: "Pausa después (ms)", tipo: "number", valor: p?.pausa_ms ?? 200, requerido: true, min: 0, max: 60000, step: 1 },
      ],
      enviar: (v) => {
        const datos = { id_comando: Number(v.id_comando), duracion_ms: v.duracion_ms, pausa_ms: v.pausa_ms };
        if (p) return this.#api.actualizarPaso(d.id_demo, p.id, datos);
        const orden = Math.max(0, ...pasos.map((x) => x.orden)) + 1;
        return this.#api.agregarPaso(d.id_demo, { ...datos, orden });
      },
    });
    if (ok) await this.#abrir(d);
  }

  async #quitarPaso(d, p) {
    await this.#ejecutar(() => this.#api.eliminarPaso(d.id_demo, p.id), "Paso quitado.");
    await this.#abrir(d);
  }

  /** Intercambia el orden de dos pasos (el orden es único: se usa un valor temporal). */
  async #mover(d, pasos, i, j) {
    const a = pasos[i];
    const b = pasos[j];
    if (!a || !b) return;
    await this.#ejecutar(async () => {
      await this.#api.actualizarPaso(d.id_demo, a.id, { orden: 1000 });
      await this.#api.actualizarPaso(d.id_demo, b.id, { orden: a.orden });
      await this.#api.actualizarPaso(d.id_demo, a.id, { orden: b.orden });
    });
    await this.#abrir(d);
  }

  async #probar(d, pasos) {
    if (!pasos.length) { this.#avisos.mostrar("La DEMO no tiene pasos.", "error"); return; }
    if (!d.activo) { this.#avisos.mostrar("Activa la DEMO antes de probarla.", "error"); return; }
    await this.#ejecutar(() => this.#api.iniciarDemo(d.id_demo), "DEMO iniciada: síguela en Control o Monitoreo.");
  }

  async #ejecutar(accion, mensaje) {
    try {
      await accion();
      if (mensaje) this.#avisos.mostrar(mensaje);
      return true;
    } catch (e) {
      this.#avisos.mostrar(e.message, "error");
      return false;
    }
  }
}
