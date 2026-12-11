// Cliente HTTP único: URL base, sesión (Authorization: Bearer), timeout, parseo JSON y errores amigables.

export class ApiError extends Error {
  /**
   * @param {string} mensaje  Texto para mostrar al operador.
   * @param {{status?: number, codigo?: string, datos?: any}} detalle
   */
  constructor(mensaje, { status = 0, codigo = "red", datos = null } = {}) {
    super(mensaje);
    this.name = "ApiError";
    this.status = status;   // 0 = sin respuesta (red, CORS, timeout)
    this.codigo = codigo;   // campo "error" de la API o un código local
    this.datos = datos;
  }
}

const MENSAJES_HTTP = {
  400: "Solicitud inválida.",
  401: "Tu sesión terminó. Inicia sesión de nuevo.",
  403: "Tu cuenta no tiene permiso para esta operación.",
  404: "El recurso no existe.",
  409: "La operación entra en conflicto con el estado actual.",
  422: "Los datos enviados no son válidos.",
  500: "Error interno del servidor.",
  502: "El servidor de la API no responde (proxy).",
  503: "Servicio no disponible.",
  504: "El servidor tardó demasiado en responder.",
};

export class HttpClient {
  #baseUrl;
  #timeoutMs;
  #obtenerToken;
  #alNoAutorizado;

  /**
   * @param {{baseUrl: string, timeoutMs: number, obtenerToken: () => string|null, alNoAutorizado?: () => void}} opciones
   */
  constructor({ baseUrl, timeoutMs, obtenerToken, alNoAutorizado }) {
    this.#baseUrl = baseUrl.replace(/\/$/, "");
    this.#timeoutMs = timeoutMs;
    this.#obtenerToken = obtenerToken;
    this.#alNoAutorizado = alNoAutorizado ?? (() => {});
  }

  get(ruta, opciones = {}) {
    return this.#solicitar("GET", ruta, opciones);
  }

  post(ruta, cuerpo, opciones = {}) {
    return this.#solicitar("POST", ruta, { ...opciones, cuerpo });
  }

  async #solicitar(metodo, ruta, { cuerpo, autenticado = false, timeoutMs = this.#timeoutMs } = {}) {
    const headers = { Accept: "application/json" };
    if (cuerpo !== undefined) headers["Content-Type"] = "application/json";
    // La sesión viaja en TODAS las peticiones (las lecturas también requieren permiso sobre la unidad).
    const token = this.#obtenerToken();
    if (token) headers.Authorization = `Bearer ${token}`;
    else if (autenticado) throw new ApiError(MENSAJES_HTTP[401], { status: 401, codigo: "sin_sesion" });

    const control = new AbortController();
    const temporizador = setTimeout(() => control.abort(), timeoutMs);
    let respuesta;
    try {
      respuesta = await fetch(`${this.#baseUrl}${ruta}`, {
        method: metodo,
        headers,
        body: cuerpo !== undefined ? JSON.stringify(cuerpo) : undefined,
        signal: control.signal,
        mode: "cors",
        credentials: "omit",
        cache: "no-store",
      });
    } catch (error) {
      if (error.name === "AbortError") {
        throw new ApiError("La API no respondió a tiempo.", { codigo: "tiempo_agotado" });
      }
      throw new ApiError("Sin conexión con la API (red o CORS).", { codigo: "red" });
    } finally {
      clearTimeout(temporizador);
    }

    const datos = await this.#leerJson(respuesta);
    if (respuesta.status === 401 && token) this.#alNoAutorizado();
    if (!respuesta.ok) {
      throw new ApiError(this.#mensajeError(respuesta.status, datos), {
        status: respuesta.status,
        codigo: typeof datos?.error === "string" ? datos.error : `http_${respuesta.status}`,
        datos,
      });
    }
    return { status: respuesta.status, datos };
  }

  async #leerJson(respuesta) {
    const textoCrudo = await respuesta.text().catch(() => "");
    if (!textoCrudo) return null;
    try {
      return JSON.parse(textoCrudo);
    } catch {
      return null;
    }
  }

  #mensajeError(status, datos) {
    // Formato de error de la API: {"error", "mensaje", "status"}
    if (typeof datos?.mensaje === "string") return datos.mensaje.slice(0, 200);
    // Validación de FastAPI (422): {"detail": [{msg, ...}]}
    if (Array.isArray(datos?.detail) && typeof datos.detail[0]?.msg === "string") {
      return `Datos no válidos: ${datos.detail[0].msg}`.slice(0, 200);
    }
    if (typeof datos?.detail === "string") return datos.detail.slice(0, 200);
    return MENSAJES_HTTP[status] ?? `Error HTTP ${status}.`;
  }
}
