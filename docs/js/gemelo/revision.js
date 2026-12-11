// Página de revisión de la fase 1: geometría, jerarquía, pivotes y articulaciones contra fotos reales.
// Todo es local: no llama a la API ni envía las fotos a ningún lado.
import { Visor, THREE } from "./visor.js";
import { construirModelo, aplicarPose, medirModelo } from "./modelo.js";
import { ARTICULACIONES, EstadoGemelo, EFECTOS, poseInicial, poseValida, limitar } from "./cinematica.js";
import { MEDIDAS, tablaMedidas } from "./medidas.js";

const $ = (id) => document.getElementById(id);
const txt = (id, t) => { $(id).textContent = t; };

let visor;
try {
  visor = new Visor($("escena"));
} catch (e) {
  txt("carga", `No se pudo iniciar WebGL: ${e.message}`);
  throw e;
}
const modelo = construirModelo(THREE);
visor.agregar(modelo.raiz);
const estado = new EstadoGemelo();
aplicarPose(THREE, modelo, estado.pose);
$("carga").hidden = true;

// ------------------------------------------------------------------ articulaciones (deslizadores)
const ETIQUETAS = { giroCabina: "Giro de cabina", brazoPrincipal: "Brazo principal", brazoSecundario: "Brazo secundario", cucharon: "Cucharón" };
const deslizadores = {};
for (const [nombre, a] of Object.entries(ARTICULACIONES)) {
  const min = Number.isFinite(a.min) ? a.min : -180;
  const max = Number.isFinite(a.max) ? a.max : 180;
  const fila = document.createElement("div");
  fila.className = "mb-1";
  const etiqueta = document.createElement("label");
  etiqueta.className = "form-label mb-0 d-flex justify-content-between";
  etiqueta.htmlFor = `art-${nombre}`;
  const nom = document.createElement("span"); nom.textContent = `${ETIQUETAS[nombre]} (${a.signo})`;
  const valor = document.createElement("output"); valor.textContent = "0°";
  etiqueta.append(nom, valor);
  const rango = document.createElement("input");
  Object.assign(rango, { type: "range", className: "form-range", id: `art-${nombre}`, min, max, step: 1, value: 0 });
  const limites = document.createElement("div");
  limites.className = "text-secondary";
  limites.textContent = `límites ${min}° a ${max}° · ${a.fuente}`;
  rango.addEventListener("input", () => {
    estado.detener();
    const deseado = Number(rango.value);
    const nuevo = nombre === "giroCabina" ? deseado : limitar(nombre, deseado);
    const prueba = { brazoPrincipal: estado.pose.brazoPrincipal, brazoSecundario: estado.pose.brazoSecundario, cucharon: estado.pose.cucharon, [nombre]: nuevo };
    const v = nombre === "giroCabina" ? { ok: true } : poseValida(prueba);
    if (!v.ok) { rango.value = String(estado.pose[nombre]); txt("tope", `Tope: ${v.motivo}.`); return; }
    txt("tope", "");
    estado.pose[nombre] = nuevo;
  });
  fila.append(etiqueta, rango, limites);
  $("articulaciones").append(fila);
  deslizadores[nombre] = { rango, valor };
}
$("btn-reposo").addEventListener("click", () => { estado.detener(); estado.pose = poseInicial(); txt("tope", ""); });

// ------------------------------------------------------------------ comandos locales
for (const comando of Object.keys(EFECTOS)) {
  const b = document.createElement("button");
  b.className = "btn btn-sm btn-outline-dark";
  b.type = "button";
  b.textContent = comando.replaceAll("_", " ").toLowerCase();
  b.addEventListener("click", () => { estado.ultimoTope = ""; estado.aplicar(comando, 1); });
  $("comandos").append(b);
}
$("btn-stop").addEventListener("click", () => estado.detener());
document.addEventListener("keydown", (e) => { if (e.key === "Escape") estado.detener(); });

// ------------------------------------------------------------------ vistas y foto de referencia
const fotos = new Map();     // vista → objectURL (solo en memoria)
let vistaActual = "perspectiva";
function mostrarFoto() {
  const img = $("foto");
  const url = fotos.get(vistaActual);
  img.hidden = !url;
  if (url && img.src !== url) img.src = url;
  const op = Number($("op-foto").value) / 100;
  const esc = Number($("esc-foto").value) / 100;
  const dx = Number($("x-foto").value); const dy = Number($("y-foto").value);
  img.style.opacity = String(op);
  img.style.height = `${esc * 100}%`;
  img.style.transform = `translate(calc(-50% + ${dx}%), calc(-50% + ${dy}%))`;
}
for (const b of document.querySelectorAll("[data-vista]")) {
  b.addEventListener("click", () => {
    vistaActual = b.dataset.vista;
    visor.usarVista(vistaActual);
    for (const o of document.querySelectorAll("[data-vista]")) o.className = `btn btn-sm ${o === b ? "btn-primary" : "btn-outline-primary"}`;
    mostrarFoto();
  });
}
$("archivo-foto").addEventListener("change", (e) => {
  const f = e.target.files?.[0];
  if (!f) return;
  if (vistaActual === "perspectiva") { alertaVista(); e.target.value = ""; return; }
  if (fotos.has(vistaActual)) URL.revokeObjectURL(fotos.get(vistaActual));
  fotos.set(vistaActual, URL.createObjectURL(f));
  e.target.value = "";
  mostrarFoto();
});
function alertaVista() { txt("tope", "Primero elige una vista ortográfica (Frente, Atrás, …) y luego carga su foto."); }
for (const id of ["op-foto", "esc-foto", "x-foto", "y-foto"]) $(id).addEventListener("input", mostrarFoto);
$("btn-completa").addEventListener("click", () => visor.pantallaCompleta());
$("btn-captura").addEventListener("click", () => {
  const a = document.createElement("a");
  a.download = `gemelo-${vistaActual}.png`;
  a.href = visor.renderer.domElement.toDataURL("image/png");
  a.click();
});

// ------------------------------------------------------------------ tabla de medidas
function filasTabla() {
  const reposo = new EstadoGemelo();
  const copia = construirModelo(THREE);
  aplicarPose(THREE, copia, reposo.pose);
  const med = medirModelo(THREE, copia);
  const filas = [
    { parte: "total", medida: "largo (modelo medido)", valor: med.largo, fuente: MEDIDAS.reposo.largo.fuente, nota: `fotos en reposo: ${MEDIDAS.reposo.largo.valor} mm · ficha del fabricante: ${MEDIDAS.total.largo.valor} mm (otra pose)` },
    { parte: "total", medida: "alto (modelo medido)", valor: med.alto, fuente: MEDIDAS.reposo.alto.fuente, nota: `fotos en reposo: ${MEDIDAS.reposo.alto.valor} mm · ficha del fabricante: ${MEDIDAS.total.alto.valor} mm (otra pose)` },
    { parte: "total", medida: "ancho (modelo medido)", valor: med.ancho, fuente: MEDIDAS.total.ancho.fuente, nota: `fabricante: ${MEDIDAS.total.ancho.valor} mm` },
    ...tablaMedidas().filter((f) => f.parte !== "total"),
  ];
  return filas;
}
const FILAS = filasTabla();
for (const f of FILAS) {
  const tr = document.createElement("tr");
  const celda = (t, clase = "") => { const td = document.createElement("td"); td.textContent = t; if (clase) td.className = clase; return td; };
  const entrada = document.createElement("input");
  Object.assign(entrada, { type: "number", className: "form-control form-control-sm", min: 0, step: 0.5, inputMode: "decimal" });
  entrada.setAttribute("aria-label", `Medida real de ${f.parte} ${f.medida}`);
  const tdEntrada = document.createElement("td"); tdEntrada.append(entrada);
  const desv = celda("—");
  entrada.addEventListener("input", () => {
    const real = Number(entrada.value);
    f.real = entrada.value === "" ? null : real;
    if (!entrada.value || !(real > 0)) { desv.textContent = "—"; desv.className = ""; return; }
    const d = f.valor - real;
    const pct = (d / real) * 100;
    desv.textContent = `${d >= 0 ? "+" : ""}${d.toFixed(1)} mm (${pct >= 0 ? "+" : ""}${pct.toFixed(1)} %)`;
    desv.className = Math.abs(pct) <= 5 ? "desv-ok" : "desv-mal";
  });
  tr.append(celda(`${f.parte} · ${f.medida}`), celda(Number(f.valor).toFixed(1)), celda(f.fuente, `fuente-${f.fuente}`), tdEntrada, desv, celda(f.nota ?? ""));
  $("tabla").append(tr);
}
$("btn-copiar").addEventListener("click", async () => {
  const lineas = ["medida\tmodelo_mm\tfuente\treal_mm", ...FILAS.map((f) => `${f.parte}.${f.medida}\t${Number(f.valor).toFixed(1)}\t${f.fuente}\t${f.real ?? ""}`)];
  try { await navigator.clipboard.writeText(lineas.join("\n")); txt("tope", "Tabla copiada al portapapeles."); }
  catch { txt("tope", "No se pudo copiar; selecciona la tabla y cópiala a mano."); }
});

// ------------------------------------------------------------------ bucle
visor.alCuadro = (dt) => {
  if (estado.paso(dt) && estado.ultimoTope) txt("tope", `Tope: ${estado.ultimoTope}.`);
  aplicarPose(THREE, modelo, estado.pose);
  for (const [n, d] of Object.entries(deslizadores)) {
    const g = estado.pose[n];
    if (document.activeElement !== d.rango) d.rango.value = String(Math.round(g));
    d.valor.textContent = `${g.toFixed(0)}°`;
  }
  const p = estado.pose;
  txt("v-pos", `x ${p.x.toFixed(0)} mm · z ${p.z.toFixed(0)} mm`);
  txt("v-rumbo", `${((p.rumbo * 180) / Math.PI).toFixed(0)}° / ${p.giroCabina.toFixed(0)}°`);
  txt("v-pistones", Object.entries(modelo.pistones).map(([k, v]) => `${k} ${v.grupo.userData.largoMm.toFixed(0)}`).join(" · "));
  txt("v-fps", String(visor.fps));
};
visor.iniciar();
globalThis.__gemelo = { estado, modelo, visor };   // solo para pruebas automáticas
