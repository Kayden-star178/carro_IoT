// Piezas de interfaz reutilizables del panel. Todo texto remoto se asigna con textContent.
import { crear, icono } from "../utils/dom.js";
import { fechaServidor, formatoFecha, formatoHora } from "../utils/fecha.js";

export function fechaHora(texto) {
  const f = fechaServidor(texto);
  return f ? `${formatoFecha(f)} ${formatoHora(f)}` : "—";
}

export function chip(texto, tipo = "neutro") {
  return crear("span", { clase: `chip chip-${tipo}`, texto });
}

export const ESTADOS_UNIDAD = {
  DISPONIBLE: ["Disponible", "ok"],
  ASIGNADO: ["Asignada", "info"],
  EXHIBICION: ["Exhibición", "aviso"],
  INACTIVO: ["Inactiva", "mal"],
};

export function chipEstado(estado) {
  const [texto, tipo] = ESTADOS_UNIDAD[estado] ?? [estado, "neutro"];
  return chip(texto, tipo);
}

export function boton(texto, { icon, clase = "btn-outline-light", titulo, alHacer } = {}) {
  const b = crear("button", { clase: `btn btn-sm ${clase}`, attrs: { type: "button" } });
  if (icon) b.append(icono(icon));
  if (texto) b.append(document.createTextNode(icon ? ` ${texto}` : texto));
  if (titulo) b.title = titulo;
  if (alHacer) b.addEventListener("click", alHacer);
  return b;
}

/**
 * @param {HTMLElement} contenedor
 * @param {{titulo: string, valor: (f:any)=>string|Node, clase?: string}[]} columnas
 * @param {any[]} filas
 */
export function tabla(contenedor, columnas, filas, { vacio = "Sin registros.", alElegir } = {}) {
  const thead = crear("thead", {}, [crear("tr", {}, columnas.map((c) =>
    crear("th", { texto: c.titulo, clase: c.clase, attrs: { scope: "col" } })))]);
  const tbody = crear("tbody");
  if (!filas.length) {
    tbody.append(crear("tr", { clase: "fila-vacia" }, [crear("td", { texto: vacio, attrs: { colspan: String(columnas.length) } })]));
  }
  for (const f of filas) {
    const tr = crear("tr");
    for (const c of columnas) {
      const v = c.valor(f);
      const td = crear("td", { clase: c.clase });
      td.append(v instanceof Node ? v : document.createTextNode(v ?? "—"));
      tr.append(td);
    }
    if (alElegir) {
      tr.classList.add("fila-elegible");
      tr.tabIndex = 0;
      tr.addEventListener("click", (e) => { if (!e.target.closest("button")) alElegir(f); });
      tr.addEventListener("keydown", (e) => { if (e.key === "Enter") alElegir(f); });
    }
    tbody.append(tr);
  }
  contenedor.replaceChildren(crear("div", { clase: "tabla-admin-caja" }, [crear("table", { clase: "tabla-admin" }, [thead, tbody])]));
}

export function paginador(contenedor, { total, limite, desde, alCambiar }) {
  const pagina = Math.floor(desde / limite) + 1;
  const paginas = Math.max(1, Math.ceil(total / limite));
  const ant = boton("", { icon: "chevron-left", titulo: "Anterior", alHacer: () => alCambiar(Math.max(0, desde - limite)) });
  const sig = boton("", { icon: "chevron-right", titulo: "Siguiente", alHacer: () => alCambiar(desde + limite) });
  ant.disabled = pagina <= 1;
  sig.disabled = pagina >= paginas;
  contenedor.replaceChildren(crear("div", { clase: "paginador" }, [
    ant, crear("span", { texto: `Página ${pagina} de ${paginas} · ${total} en total` }), sig,
  ]));
}

// ------------------------------- avisos -------------------------------
export class Avisos {
  #raiz;

  constructor(raiz) {
    this.#raiz = raiz;
  }

  mostrar(texto, tipo = "ok") {
    const a = crear("div", { clase: `aviso aviso-${tipo}`, attrs: { role: tipo === "error" ? "alert" : "status" } }, [
      icono(tipo === "error" ? "exclamation-octagon" : "check-circle"), crear("span", { texto }),
    ]);
    this.#raiz.append(a);
    while (this.#raiz.children.length > 3) this.#raiz.firstElementChild.remove();
    setTimeout(() => a.remove(), tipo === "error" ? 7000 : 3500);
  }
}

// ------------------------------- diálogos -------------------------------
function dialogoBase(titulo, iconoNombre) {
  const dlg = crear("dialog", { clase: "dlg-admin" });
  const form = crear("form", { attrs: { novalidate: "" } });
  form.append(crear("h2", {}, [icono(iconoNombre), document.createTextNode(` ${titulo}`)]));
  dlg.append(form);
  document.body.append(dlg);
  dlg.addEventListener("close", () => dlg.remove());
  return { dlg, form };
}

/**
 * Formulario en un diálogo. enviar(datos) puede lanzar un error: se muestra sin cerrar.
 * @param {{titulo: string, icon?: string, campos: any[], textoBoton?: string, enviar: (d:any)=>Promise<any>, nota?: string}} o
 */
export function formulario({ titulo, icon = "pencil-square", campos, textoBoton = "Guardar", enviar, nota }) {
  return new Promise((resolver) => {
    const { dlg, form } = dialogoBase(titulo, icon);
    if (nota) form.append(crear("p", { clase: "small text-secondary", texto: nota }));
    const controles = {};
    for (const c of campos) {
      const id = `f-${c.nombre}-${Math.random().toString(36).slice(2, 7)}`;
      let control;
      if (c.tipo === "select") {
        control = crear("select", { clase: "form-select", attrs: { id, name: c.nombre } });
        for (const [valor, texto] of c.opciones) control.append(crear("option", { texto, attrs: { value: String(valor) } }));
        if (c.valor !== undefined && c.valor !== null) control.value = String(c.valor);
      } else if (c.tipo === "checkbox") {
        control = crear("input", { clase: "form-check-input", attrs: { id, name: c.nombre, type: "checkbox" } });
        control.checked = Boolean(c.valor);
      } else if (c.tipo === "textarea") {
        control = crear("textarea", { clase: "form-control", attrs: { id, name: c.nombre, rows: "2" } });
        control.value = c.valor ?? "";
      } else {
        control = crear("input", { clase: "form-control", attrs: { id, name: c.nombre, type: c.tipo ?? "text" } });
        control.value = c.valor ?? "";
      }
      for (const a of ["maxlength", "minlength", "min", "max", "pattern", "autocomplete", "placeholder", "step"]) {
        if (c[a] !== undefined) control.setAttribute(a, String(c[a]));
      }
      if (c.requerido) control.required = true;
      controles[c.nombre] = { control, c };
      const grupo = c.tipo === "checkbox"
        ? crear("div", { clase: "form-check mb-2" }, [control, crear("label", { clase: "form-check-label", texto: c.etiqueta, attrs: { for: id } })])
        : crear("div", { clase: "mb-2" }, [crear("label", { clase: "form-label", texto: c.etiqueta, attrs: { for: id } }), control]);
      if (c.ayuda) grupo.append(crear("div", { clase: "form-text", texto: c.ayuda }));
      form.append(grupo);
    }
    const error = crear("p", { clase: "dlg-error", attrs: { role: "alert" } });
    const cancelar = crear("button", { clase: "btn btn-outline-secondary", texto: "Cancelar", attrs: { type: "button" } });
    const aceptar = crear("button", { clase: "btn btn-primary", texto: textoBoton, attrs: { type: "submit" } });
    form.append(error, crear("div", { clase: "dlg-acciones" }, [cancelar, aceptar]));
    cancelar.addEventListener("click", () => { dlg.close(); resolver(null); });
    dlg.addEventListener("cancel", () => resolver(null));

    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      error.textContent = "";
      const datos = {};
      for (const [nombre, { control, c }] of Object.entries(controles)) {
        if (!control.checkValidity()) {
          error.textContent = `Revisa «${c.etiqueta}»: ${control.validationMessage}`;
          control.focus();
          return;
        }
        if (c.tipo === "checkbox") datos[nombre] = control.checked;
        else if (c.tipo === "number") datos[nombre] = control.value === "" ? null : Number(control.value);
        else datos[nombre] = control.value.trim() === "" ? null : control.value.trim();
      }
      aceptar.disabled = true;
      try {
        const r = await enviar(datos);
        // Las contraseñas no se quedan en el DOM.
        for (const { control, c } of Object.values(controles)) if (c.tipo === "password") control.value = "";
        dlg.close();
        resolver(r ?? true);
      } catch (ex) {
        error.textContent = ex?.message ?? "No se pudo guardar.";
      } finally {
        aceptar.disabled = false;
      }
    });
    dlg.showModal();
    Object.values(controles)[0]?.control.focus();
  });
}

/** Confirmación. Con `escribir`, el botón se habilita solo al teclear ese texto exacto. */
export function confirmar({ titulo, mensaje, textoBoton = "Confirmar", peligro = false, escribir }) {
  return new Promise((resolver) => {
    const { dlg, form } = dialogoBase(titulo, peligro ? "exclamation-triangle" : "question-circle");
    form.append(crear("p", { texto: mensaje }));
    const aceptar = crear("button", { clase: `btn ${peligro ? "btn-danger" : "btn-primary"}`, texto: textoBoton, attrs: { type: "submit" } });
    if (escribir) {
      const entrada = crear("input", { clase: "form-control", attrs: { autocomplete: "off", "aria-label": `Escribe ${escribir}` } });
      form.append(crear("p", { clase: "small", texto: `Para confirmar escribe: ${escribir}` }), entrada);
      aceptar.disabled = true;
      entrada.addEventListener("input", () => { aceptar.disabled = entrada.value.trim() !== escribir; });
      setTimeout(() => entrada.focus());
    }
    const cancelar = crear("button", { clase: "btn btn-outline-secondary", texto: "Cancelar", attrs: { type: "button" } });
    form.append(crear("div", { clase: "dlg-acciones" }, [cancelar, aceptar]));
    cancelar.addEventListener("click", () => { dlg.close(); resolver(false); });
    dlg.addEventListener("cancel", () => resolver(false));
    form.addEventListener("submit", (e) => { e.preventDefault(); dlg.close(); resolver(true); });
    dlg.showModal();
  });
}

/** Muestra un secreto UNA vez (clave de dispositivo) con botón para copiar. */
export function mostrarSecreto({ titulo, secreto, aviso }) {
  return new Promise((resolver) => {
    const { dlg, form } = dialogoBase(titulo, "key");
    const campo = crear("input", { clase: "form-control font-monospace", attrs: { readonly: "", "aria-label": "Clave" } });
    campo.value = secreto;
    const estado = crear("span", { clase: "small text-secondary", attrs: { role: "status" } });
    const copiar = boton("Copiar", { icon: "clipboard", alHacer: async () => {
      try { await navigator.clipboard.writeText(secreto); estado.textContent = "Copiada."; }
      catch { campo.select(); estado.textContent = "Selecciónala y cópiala con Ctrl+C."; }
    } });
    form.append(crear("p", { clase: "aviso-secreto", texto: aviso }), campo,
      crear("div", { clase: "d-flex gap-2 align-items-center mt-2" }, [copiar, estado]));
    const listo = crear("button", { clase: "btn btn-primary", texto: "Ya la guardé", attrs: { type: "submit" } });
    form.append(crear("div", { clase: "dlg-acciones" }, [listo]));
    form.addEventListener("submit", (e) => { e.preventDefault(); campo.value = ""; dlg.close(); resolver(); });
    dlg.addEventListener("cancel", (e) => e.preventDefault());   // obliga a confirmar que la guardó
    dlg.showModal();
  });
}
