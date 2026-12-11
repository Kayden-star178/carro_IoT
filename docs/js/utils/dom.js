// Utilidades de DOM. Todo texto se asigna con textContent: el JSON remoto nunca se inserta como HTML.

export function $(selector, raiz = document) {
  const elemento = raiz.querySelector(selector);
  if (!elemento) throw new Error(`No existe el elemento ${selector}`);
  return elemento;
}

/**
 * Crea un elemento de forma segura.
 * @param {string} etiqueta
 * @param {{clase?: string, texto?: string, attrs?: Record<string,string>}} opciones
 * @param {Node[]} hijos
 */
export function crear(etiqueta, { clase, texto, attrs } = {}, hijos = []) {
  const elemento = document.createElement(etiqueta);
  if (clase) elemento.className = clase;
  if (texto !== undefined) elemento.textContent = texto;
  for (const [nombre, valor] of Object.entries(attrs ?? {})) elemento.setAttribute(nombre, valor);
  for (const hijo of hijos) elemento.append(hijo);
  return elemento;
}

export function icono(nombre) {
  return crear("i", { clase: `bi bi-${nombre}`, attrs: { "aria-hidden": "true" } });
}

export function horaLocal(fecha = new Date()) {
  return fecha.toLocaleTimeString("es-MX", { hour: "2-digit", minute: "2-digit", second: "2-digit" });
}
