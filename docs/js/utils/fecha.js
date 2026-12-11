// Fechas del backend.
// MySQL devuelve TIMESTAMP en la zona de la sesión, que el backend fija en UTC (SET time_zone='+00:00'),
// pero la API las serializa SIN zona ("2026-12-11T06:13:43"). Si el navegador las leyera tal cual las
// tomaría como hora local (error de 6 h). Aquí se interpretan como UTC y se muestran en CONFIG.ZONA_HORARIA.
// Las marcas temporales de WSS ya traen zona ("…+00:00") y se respetan.
import { CONFIG } from "../config.js";

const TIENE_ZONA = /([zZ]|[+-]\d{2}:?\d{2})$/;

/** @returns {Date|null} */
export function fechaServidor(texto) {
  if (typeof texto !== "string" || texto.length < 10) return null;
  const iso = TIENE_ZONA.test(texto) ? texto : `${texto}Z`;
  const fecha = new Date(iso);
  return Number.isNaN(fecha.getTime()) ? null : fecha;
}

const FORMATO_FECHA = new Intl.DateTimeFormat("es-MX", {
  timeZone: CONFIG.ZONA_HORARIA, day: "2-digit", month: "2-digit", year: "numeric",
});
const FORMATO_HORA = new Intl.DateTimeFormat("es-MX", {
  timeZone: CONFIG.ZONA_HORARIA, hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false,
});

export function formatoFecha(fecha) {
  return fecha ? FORMATO_FECHA.format(fecha) : "—";
}

export function formatoHora(fecha) {
  return fecha ? FORMATO_HORA.format(fecha) : "—";
}

/** "hace 12 s", "hace 3 min"… para indicar antigüedad. */
export function haceCuanto(fecha, ahora = new Date()) {
  if (!fecha) return "";
  const s = Math.max(0, Math.round((ahora - fecha) / 1000));
  if (s < 60) return `hace ${s} s`;
  const m = Math.round(s / 60);
  if (m < 60) return `hace ${m} min`;
  const h = Math.round(m / 60);
  return h < 48 ? `hace ${h} h` : `hace ${Math.round(h / 24)} d`;
}
