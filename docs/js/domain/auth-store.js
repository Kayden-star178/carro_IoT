// Clave de operador (X-API-Key) escrita por el usuario en tiempo de ejecución.
// Se guarda solo en sessionStorage (se borra al cerrar la pestaña) y nunca en el repositorio.

const LLAVE = "control-iot.api-key";

export class AuthStore {
  #memoria = null;   // respaldo si el navegador bloquea sessionStorage

  obtener() {
    try {
      return sessionStorage.getItem(LLAVE) ?? this.#memoria;
    } catch {
      return this.#memoria;
    }
  }

  guardar(clave) {
    const limpia = String(clave ?? "").trim();
    if (!limpia) return false;
    this.#memoria = limpia;
    try {
      sessionStorage.setItem(LLAVE, limpia);
    } catch {
      /* se conserva en memoria */
    }
    return true;
  }

  borrar() {
    this.#memoria = null;
    try {
      sessionStorage.removeItem(LLAVE);
    } catch {
      /* nada que borrar */
    }
  }

  get tieneClave() {
    return Boolean(this.obtener());
  }
}
