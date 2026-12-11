// Cliente del servicio auxiliar de voz (POST /voice/interpret). Envía FormData con el audio y la
// sesión (Bearer). El servicio solo PROPONE; nada se ejecuta aquí. Sin claves de IA en el navegador.
import { CONFIG, ENDPOINTS } from "./config.js";

export class ErrorIA extends Error {
  constructor(mensaje, { status = 0, codigo = "red", reintentarEnS = null } = {}) {
    super(mensaje);
    this.status = status;
    this.codigo = codigo;
    this.reintentarEnS = reintentarEnS;
  }
}

const CAMPOS = ["valido", "transcripcion", "codigo", "comando", "duracion_ms", "tipo", "motivo", "proveedor", "modelo", "latencia_ms", "id_propuesta", "vigencia_ms"];

/** Valida la forma de la propuesta: cualquier desviación se trata como inválida. */
export function validarPropuesta(d) {
  if (!d || typeof d !== "object" || Array.isArray(d)) return null;
  if (CAMPOS.some((c) => !(c in d)) || Object.keys(d).some((k) => !CAMPOS.includes(k))) return null;
  if (typeof d.valido !== "boolean" || typeof d.transcripcion !== "string" || typeof d.motivo !== "string") return null;
  if (typeof d.id_propuesta !== "string" || !/^[0-9a-f]{32}$/.test(d.id_propuesta)) return null;
  if (!Number.isInteger(d.duracion_ms) || d.duracion_ms < 0 || d.duracion_ms > 5000) return null;
  if (!Number.isInteger(d.vigencia_ms) || d.vigencia_ms <= 0) return null;
  if (d.valido) {
    if (!Number.isInteger(d.codigo) || typeof d.comando !== "string" || !["MOVIMIENTO", "PULSO", "PARO"].includes(d.tipo)) return null;
  } else if (d.codigo !== null || d.comando !== null) {
    return null;
  }
  return d;
}

export class ClienteIA {
  #base;
  #sesion;

  constructor({ baseUrl = CONFIG.VOZ_BASE_URL, sesion }) {
    this.#base = baseUrl.replace(/\/$/, "");
    this.#sesion = sesion;
  }

  async salud() {
    const control = new AbortController();
    const reloj = setTimeout(() => control.abort(), CONFIG.HTTP_TIMEOUT_MS);
    try {
      const r = await fetch(`${this.#base}${ENDPOINTS.vozSalud()}`, { signal: control.signal, mode: "cors", credentials: "omit", cache: "no-store" });
      if (!r.ok) throw new ErrorIA(`Servicio de voz: HTTP ${r.status}`, { status: r.status, codigo: `http_${r.status}` });
      return await r.json();
    } catch (e) {
      if (e instanceof ErrorIA) throw e;
      throw new ErrorIA(e.name === "AbortError" ? "El servicio de voz no respondió." : "Sin conexión con el servicio de voz.");
    } finally {
      clearTimeout(reloj);
    }
  }

  /** @returns {Promise<object>} propuesta validada */
  async interpretar({ blob, proveedor, idVehiculo, textoPrueba = null }) {
    const token = this.#sesion.obtener()?.token;
    if (!token) throw new ErrorIA("Inicia sesión para usar la voz.", { status: 401, codigo: "sin_sesion" });
    const datos = new FormData();
    datos.append("audio", blob, blob.type === "audio/wav" ? "orden.wav" : "orden.webm");
    datos.append("proveedor", proveedor);
    datos.append("id_vehiculo", String(idVehiculo));
    if (textoPrueba) datos.append("texto_prueba", textoPrueba);
    const control = new AbortController();
    const reloj = setTimeout(() => control.abort(), CONFIG.IA_TIMEOUT_MS);
    let r;
    try {
      r = await fetch(`${this.#base}${ENDPOINTS.vozInterpretar()}`, {
        method: "POST", body: datos, headers: { Authorization: `Bearer ${token}` },
        signal: control.signal, mode: "cors", credentials: "omit", cache: "no-store",
      });
    } catch (e) {
      throw new ErrorIA(e.name === "AbortError" ? "La interpretación tardó demasiado." : "Sin conexión con el servicio de voz.",
        { codigo: e.name === "AbortError" ? "tiempo_agotado" : "red" });
    } finally {
      clearTimeout(reloj);
    }
    let cuerpo = null;
    try { cuerpo = await r.json(); } catch { cuerpo = null; }
    if (!r.ok) {
      const mensaje = typeof cuerpo?.mensaje === "string" ? cuerpo.mensaje : `Servicio de voz: HTTP ${r.status}`;
      const espera = Number.parseInt(r.headers.get("Retry-After") ?? cuerpo?.reintentar_en_s ?? "", 10);
      throw new ErrorIA(mensaje, { status: r.status, codigo: cuerpo?.error ?? `http_${r.status}`, reintentarEnS: Number.isFinite(espera) ? espera : null });
    }
    const propuesta = validarPropuesta(cuerpo);
    if (!propuesta) throw new ErrorIA("La respuesta del servicio de voz no cumple el contrato; se rechaza.", { status: r.status, codigo: "contrato" });
    return propuesta;
  }
}
