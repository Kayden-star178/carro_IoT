// Sesión de Administrador/Usuario: token ses_… en sessionStorage (se borra al cerrar la pestaña).
// Nunca se guarda la contraseña. El servidor solo conoce el SHA-256 del token.
import { fechaServidor } from "../utils/fecha.js";

export class SesionStore {
  #llave;
  #memoria = null;

  constructor(llave = "iot.sesion") {
    this.#llave = llave;
  }

  /** @returns {{token: string, expira_en: string, usuario: {id_usuario:number,email:string,nombre:string,rol:string}}|null} */
  obtener() {
    let crudo = this.#memoria;
    try { crudo = sessionStorage.getItem(this.#llave) ?? crudo; } catch { /* memoria */ }
    if (!crudo) return null;
    try {
      const s = JSON.parse(crudo);
      const expira = fechaServidor(s.expira_en);
      if (!s.token || !expira || expira <= new Date()) {
        this.borrar();
        return null;
      }
      return s;
    } catch {
      this.borrar();
      return null;
    }
  }

  get token() {
    return this.obtener()?.token ?? null;
  }

  guardar(sesion) {
    // Solo campos conocidos (nunca la contraseña). Invitado: unidad y comandos permitidos.
    const crudo = JSON.stringify({
      token: sesion.token, expira_en: sesion.expira_en, usuario: sesion.usuario,
      id_vehiculo: sesion.id_vehiculo ?? null, codigos: Array.isArray(sesion.codigos) ? sesion.codigos : null,
    });
    this.#memoria = crudo;
    try { sessionStorage.setItem(this.#llave, crudo); } catch { /* memoria */ }
  }

  borrar() {
    this.#memoria = null;
    try { sessionStorage.removeItem(this.#llave); } catch { /* nada */ }
  }
}
