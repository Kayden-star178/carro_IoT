// Cuentas: Administradores y Usuarios (compradores).
import { crear } from "../utils/dom.js";
import { boton, chip, confirmar, fechaHora, formulario, paginador, tabla } from "./ui.js";

const LIMITE = 20;
const PATRON_EMAIL = "^[^@\\s]{1,64}@[^@\\s]+\\.[^@\\s]{2,}$";

export class SeccionUsuarios {
  #api;
  #avisos;
  #yo;
  #tabla;
  #pag;
  #buscar;
  #rol;
  #desde = 0;

  constructor(raiz, { api, avisos, yo }) {
    this.#api = api;
    this.#avisos = avisos;
    this.#yo = yo;
    this.#buscar = crear("input", { clase: "form-control form-control-sm", attrs: { type: "search", placeholder: "Buscar nombre o correo", maxlength: "60", "aria-label": "Buscar" } });
    this.#rol = crear("select", { clase: "form-select form-select-sm", attrs: { "aria-label": "Rol" } });
    for (const [v, t] of [["", "Todos los roles"], ["USUARIO", "Usuarios"], ["ADMIN", "Administradores"]]) {
      this.#rol.append(crear("option", { texto: t, attrs: { value: v } }));
    }
    let espera;
    this.#buscar.addEventListener("input", () => { clearTimeout(espera); espera = setTimeout(() => this.cargar(0), 350); });
    this.#rol.addEventListener("change", () => this.cargar(0));
    this.#tabla = crear("div");
    this.#pag = crear("div");
    raiz.replaceChildren(
      crear("div", { clase: "barra-seccion" }, [
        crear("h2", { texto: "Cuentas" }),
        boton("Nueva cuenta", { icon: "person-plus", clase: "btn-primary", alHacer: () => this.#crear() }),
      ]),
      crear("div", { clase: "filtros" }, [this.#buscar, this.#rol]),
      this.#tabla, this.#pag,
    );
  }

  async cargar(desde = this.#desde) {
    this.#desde = desde;
    try {
      const r = await this.#api.get("/admin/usuarios", {
        rol: this.#rol.value, buscar: this.#buscar.value.trim(), limite: LIMITE, desde,
      });
      tabla(this.#tabla, [
        { titulo: "Nombre", valor: (u) => u.nombre },
        { titulo: "Correo", valor: (u) => u.email },
        { titulo: "Rol", valor: (u) => chip(u.rol === "ADMIN" ? "Administrador" : "Usuario", u.rol === "ADMIN" ? "info" : "neutro") },
        { titulo: "Estado", valor: (u) => chip(u.activo ? "Activa" : "Desactivada", u.activo ? "ok" : "mal") },
        { titulo: "Unidades", valor: (u) => String(u.unidades ?? 0), clase: "num" },
        { titulo: "Alta", valor: (u) => fechaHora(u.creado_en) },
        { titulo: "", clase: "acciones", valor: (u) => crear("div", { clase: "d-flex gap-1" }, [
          boton("Editar", { icon: "pencil", alHacer: () => this.#editar(u) }),
          boton("", { icon: "key", titulo: "Restablecer contraseña", alHacer: () => this.#password(u) }),
        ]) },
      ], r.elementos, { vacio: "No hay cuentas con ese filtro." });
      paginador(this.#pag, { total: r.total, limite: LIMITE, desde, alCambiar: (d) => this.cargar(d) });
    } catch (e) {
      this.#avisos.mostrar(e.message, "error");
    }
  }

  async #crear() {
    const ok = await formulario({
      titulo: "Nueva cuenta", icon: "person-plus", textoBoton: "Crear",
      nota: "La contraseña se guarda cifrada (Argon2id). Compártela con la persona por un medio seguro; podrá cambiarla.",
      campos: [
        { nombre: "nombre", etiqueta: "Nombre completo", requerido: true, minlength: 2, maxlength: 100 },
        { nombre: "email", etiqueta: "Correo", tipo: "email", requerido: true, maxlength: 120, pattern: PATRON_EMAIL, autocomplete: "off" },
        { nombre: "rol", etiqueta: "Rol", tipo: "select", valor: "USUARIO", opciones: [["USUARIO", "Usuario (comprador)"], ["ADMIN", "Administrador"]] },
        { nombre: "password", etiqueta: "Contraseña inicial", tipo: "password", requerido: true, minlength: 10, maxlength: 128, autocomplete: "new-password", ayuda: "Mínimo 10 caracteres." },
      ],
      enviar: (d) => this.#api.post("/admin/usuarios", d),
    });
    if (ok) { this.#avisos.mostrar("Cuenta creada."); this.cargar(0); }
  }

  async #editar(u) {
    const propia = u.id_usuario === this.#yo().id_usuario;
    const ok = await formulario({
      titulo: `Editar · ${u.email}`,
      nota: "Cambiar el rol o desactivar la cuenta cierra sus sesiones y sus conexiones en ese momento.",
      campos: [
        { nombre: "nombre", etiqueta: "Nombre", valor: u.nombre, requerido: true, minlength: 2, maxlength: 100 },
        ...(propia ? [] : [
          { nombre: "rol", etiqueta: "Rol", tipo: "select", valor: u.rol, opciones: [["USUARIO", "Usuario (comprador)"], ["ADMIN", "Administrador"]] },
          { nombre: "activo", etiqueta: "Cuenta activa", tipo: "checkbox", valor: u.activo },
        ]),
      ],
      enviar: async (d) => {
        if (!propia && (d.rol !== u.rol || d.activo !== Boolean(u.activo))) {
          const sigue = await confirmar({
            titulo: "Confirmar cambio", peligro: !d.activo,
            mensaje: `${u.nombre} perderá su sesión actual${d.activo ? " y entrará con el nuevo rol" : " y no podrá entrar"}.`,
          });
          if (!sigue) throw new Error("Cambio cancelado.");
        }
        return this.#api.post(`/admin/usuarios/${u.id_usuario}/actualizar`, d);
      },
    });
    if (ok) { this.#avisos.mostrar("Cuenta actualizada."); this.cargar(); }
  }

  async #password(u) {
    const ok = await formulario({
      titulo: `Restablecer contraseña · ${u.email}`, icon: "key", textoBoton: "Restablecer",
      nota: "Se cerrarán todas sus sesiones.",
      campos: [{ nombre: "password", etiqueta: "Contraseña nueva", tipo: "password", requerido: true, minlength: 10, maxlength: 128, autocomplete: "new-password" }],
      enviar: (d) => this.#api.post(`/admin/usuarios/${u.id_usuario}/password`, d),
    });
    if (ok) this.#avisos.mostrar("Contraseña restablecida.");
  }
}
