// Administración: inicio de sesión (solo ADMIN) y secciones Panel, Cuentas, Modelos, Unidades y Bitácora.
import { CONFIG } from "../config.js";
import { ClienteSesion } from "../api/cliente-sesion.js";
import { SesionStore } from "../domain/sesion-store.js";
import { Navegacion } from "../ui/navegacion.js";
import { $ } from "../utils/dom.js";
import { Avisos, formulario } from "./ui.js";
import { SeccionPanel } from "./seccion-panel.js";
import { SeccionUsuarios } from "./seccion-usuarios.js";
import { SeccionModelos } from "./seccion-modelos.js";
import { SeccionUnidades } from "./seccion-unidades.js";
import { SeccionBitacora } from "./seccion-bitacora.js";

class AppAdmin {
  #sesion = new SesionStore("iot.sesion");
  #avisos = new Avisos($("#avisos"));
  #api;
  #secciones = null;
  #navegacion = null;

  constructor() {
    this.#api = new ClienteSesion({
      baseUrl: CONFIG.API_BASE_URL,
      timeoutMs: CONFIG.HTTP_TIMEOUT_MS,
      obtenerToken: () => this.#sesion.token,
      alExpirar: () => this.#salirLocal("Tu sesión terminó. Inicia sesión de nuevo."),
    });
  }

  async iniciar() {
    $("#form-login").addEventListener("submit", (e) => this.#entrar(e));
    $("#btn-salir").addEventListener("click", () => this.#salir());
    $("#btn-password").addEventListener("click", () => this.#cambiarPassword());

    const s = this.#sesion.obtener();
    if (s?.usuario?.rol !== "ADMIN") {
      this.#mostrarLogin();
      return;
    }
    try {
      const yo = await this.#api.get("/auth/yo");   // confirma que el token sigue vigente
      if (yo.tipo !== "ADMIN") throw new Error("rol");
      this.#mostrarPanel();
    } catch {
      this.#salirLocal();
    }
  }

  // ------------------------------ sesión ------------------------------
  async #entrar(e) {
    e.preventDefault();
    const email = $("#login-email");
    const password = $("#login-password");
    const error = $("#login-error");
    const enviar = $("#login-enviar");
    error.textContent = "";
    if (!email.checkValidity() || !password.value) {
      error.textContent = "Escribe tu correo y tu contraseña.";
      return;
    }
    enviar.disabled = true;
    try {
      const r = await this.#api.publico("POST", "/auth/login", { email: email.value.trim(), password: password.value });
      password.value = "";
      this.#sesion.guardar(r);
      if (r.usuario.rol !== "ADMIN") {
        await this.#api.post("/auth/logout").catch(() => {});
        this.#sesion.borrar();
        error.textContent = "Esta sección es solo para Administradores.";
        return;
      }
      this.#mostrarPanel();
    } catch (ex) {
      error.textContent = ex.message;
    } finally {
      password.value = "";
      enviar.disabled = false;
    }
  }

  async #salir() {
    await this.#api.post("/auth/logout").catch(() => {});
    this.#salirLocal("Sesión cerrada.");
  }

  #salirLocal(mensaje) {
    this.#sesion.borrar();
    this.#mostrarLogin();
    if (mensaje) this.#avisos.mostrar(mensaje, "ok");
  }

  async #cambiarPassword() {
    const ok = await formulario({
      titulo: "Cambiar mi contraseña", icon: "shield-lock", textoBoton: "Cambiar",
      nota: "Al cambiarla se cierran todas tus sesiones y tendrás que volver a entrar.",
      campos: [
        { nombre: "password_actual", etiqueta: "Contraseña actual", tipo: "password", requerido: true, maxlength: 128, autocomplete: "current-password" },
        { nombre: "password_nueva", etiqueta: "Contraseña nueva", tipo: "password", requerido: true, minlength: 10, maxlength: 128, autocomplete: "new-password" },
      ],
      enviar: (d) => this.#api.post("/auth/password", d),
    });
    if (ok) this.#salirLocal("Contraseña actualizada. Entra con la nueva.");
  }

  // ------------------------------ vistas ------------------------------
  #mostrarLogin() {
    $("#vista-panel").hidden = true;
    $("#vista-login").hidden = false;
    $("#btn-salir").hidden = true;
    $("#btn-password").hidden = true;
    $("#usuario-actual").textContent = "Plataforma IoT";
    $("#login-email").focus();
  }

  #mostrarPanel() {
    const usuario = this.#sesion.obtener().usuario;
    $("#vista-login").hidden = true;
    $("#vista-panel").hidden = false;
    $("#btn-salir").hidden = false;
    $("#btn-password").hidden = false;
    $("#usuario-actual").textContent = `${usuario.nombre} · Administrador`;

    if (!this.#secciones) {
      const comun = { api: this.#api, avisos: this.#avisos, yo: () => this.#sesion.obtener()?.usuario ?? {} };
      this.#secciones = {
        panel: new SeccionPanel($("#sec-panel"), comun),
        usuarios: new SeccionUsuarios($("#sec-usuarios"), comun),
        modelos: new SeccionModelos($("#sec-modelos"), comun),
        unidades: new SeccionUnidades($("#sec-unidades"), comun),
        bitacora: new SeccionBitacora($("#sec-bitacora"), comun),
      };
      this.#navegacion = new Navegacion({
        vistas: Object.fromEntries(Object.keys(this.#secciones).map((k) => [k, $(`#sec-${k}`)])),
        enlaces: document.querySelectorAll(".tabs-admin [data-vista]"),
        titulos: {
          panel: "Panel · Administración", usuarios: "Cuentas · Administración", modelos: "Modelos · Administración",
          unidades: "Unidades · Administración", bitacora: "Bitácora · Administración",
        },
        inicial: "panel",
      });
      this.#navegacion.on("cambio", ({ nombre }) => this.#secciones[nombre]?.cargar(0));
    }
    this.#secciones[this.#navegacion.actual].cargar(0);
  }
}

new AppAdmin().iniciar().catch((e) => console.error("No se pudo iniciar Administración", e));
