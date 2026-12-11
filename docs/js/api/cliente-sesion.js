// Cliente HTTP con sesión (Authorization: Bearer ses_… / inv_…). Lo usan Administración,
// Mis vehículos e Invitado. Mismo formato de errores que http-client.js.
import { ApiError } from "./http-client.js";

const MENSAJES = {
  400: "Solicitud inválida.",
  401: "Tu sesión terminó. Inicia sesión de nuevo.",
  403: "No tienes permiso para esta operación.",
  404: "No encontrado.",
  409: "La operación entra en conflicto con el estado actual.",
  422: "Los datos enviados no son válidos.",
  429: "Demasiados intentos. Espera unos minutos.",
  500: "Error interno del servidor.",
  502: "El servidor de la API no responde.",
  503: "Servicio no disponible.",
};

export class ClienteSesion {
  #base;
  #timeout;
  #token;
  #alExpirar;

  /**
   * @param {{baseUrl: string, timeoutMs: number, obtenerToken: () => string|null, alExpirar?: () => void}} o
   */
  constructor({ baseUrl, timeoutMs, obtenerToken, alExpirar }) {
    this.#base = baseUrl.replace(/\/$/, "");
    this.#timeout = timeoutMs;
    this.#token = obtenerToken;
    this.#alExpirar = alExpirar ?? (() => {});
  }

  get(ruta, parametros) {
    const qs = parametros ? new URLSearchParams(
      Object.entries(parametros).filter(([, v]) => v !== undefined && v !== null && v !== "")
    ).toString() : "";
    return this.#solicitar("GET", qs ? `${ruta}?${qs}` : ruta);
  }

  post(ruta, cuerpo) {
    return this.#solicitar("POST", ruta, cuerpo ?? {});
  }

  /** Sin token (inicio de sesión, catálogo público). */
  publico(metodo, ruta, cuerpo) {
    return this.#solicitar(metodo, ruta, cuerpo, false);
  }

  async #solicitar(metodo, ruta, cuerpo, autenticado = true) {
    const headers = { Accept: "application/json" };
    if (cuerpo !== undefined) headers["Content-Type"] = "application/json";
    if (autenticado) {
      const token = this.#token();
      if (!token) {
        this.#alExpirar();
        throw new ApiError(MENSAJES[401], { status: 401, codigo: "sin_sesion" });
      }
      headers.Authorization = `Bearer ${token}`;
    }
    const control = new AbortController();
    const reloj = setTimeout(() => control.abort(), this.#timeout);
    let r;
    try {
      r = await fetch(`${this.#base}${ruta}`, {
        method: metodo, headers, signal: control.signal, mode: "cors", credentials: "omit",
        cache: "no-store", body: cuerpo !== undefined ? JSON.stringify(cuerpo) : undefined,
      });
    } catch (e) {
      throw new ApiError(e.name === "AbortError" ? "La API no respondió a tiempo." : "Sin conexión con la API.",
        { codigo: e.name === "AbortError" ? "tiempo_agotado" : "red" });
    } finally {
      clearTimeout(reloj);
    }
    const texto = await r.text().catch(() => "");
    let datos = null;
    try { datos = texto ? JSON.parse(texto) : null; } catch { datos = null; }
    if (!r.ok) {
      if (r.status === 401 && autenticado) this.#alExpirar();
      throw new ApiError(this.#mensaje(r.status, datos), {
        status: r.status, codigo: typeof datos?.error === "string" ? datos.error : `http_${r.status}`, datos,
      });
    }
    return datos;
  }

  #mensaje(status, datos) {
    if (typeof datos?.mensaje === "string") return datos.mensaje.slice(0, 200);
    if (Array.isArray(datos?.detail) && datos.detail[0]?.msg) {
      const campo = Array.isArray(datos.detail[0].loc) ? datos.detail[0].loc.at(-1) : "";
      return `Revisa ${campo ? `«${campo}»` : "los datos"}: ${String(datos.detail[0].msg)}`.slice(0, 200);
    }
    return MENSAJES[status] ?? `Error HTTP ${status}.`;
  }
}
