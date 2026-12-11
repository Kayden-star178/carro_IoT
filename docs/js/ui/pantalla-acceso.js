// Acceso a la app de Control: inicio de sesión, «Mis vehículos» (elegir la unidad a controlar) y
// catálogo público de INVITADO (unidades en exhibición, sesión de 5 minutos).
// Comprador: sus unidades asignadas, con autorización de soporte. Administrador: unidades del sistema.
import { ENDPOINTS } from "../config.js";
import { crear, icono } from "../utils/dom.js";
import { fechaServidor, formatoHora } from "../utils/fecha.js";

const LLAVE_VEHICULO = "iot.vehiculo";
const LLAVE_ELEGIR = "iot.elegir";
const LLAVE_AVISO = "iot.aviso";      // mensaje para mostrar tras recargar (p. ej. «tu tiempo terminó»)

export function dejarAviso(texto) {
  try { sessionStorage.setItem(LLAVE_AVISO, texto); } catch { /* nada */ }
}

function tomarAviso() {
  try {
    const t = sessionStorage.getItem(LLAVE_AVISO);
    sessionStorage.removeItem(LLAVE_AVISO);
    return t;
  } catch { return null; }
}   // el usuario pidió ver «Mis vehículos» (no entrar directo)
const ESTADOS = { DISPONIBLE: "Disponible", ASIGNADO: "De un cliente", EXHIBICION: "Exhibición", INACTIVO: "Inactiva" };

export function vehiculoGuardado() {
  try { return Number.parseInt(sessionStorage.getItem(LLAVE_VEHICULO) ?? "", 10) || null; } catch { return null; }
}

export function olvidarVehiculo() {
  try { sessionStorage.removeItem(LLAVE_VEHICULO); } catch { /* nada */ }
}

/** Botón «Mis vehículos»: muestra la lista aunque el comprador tenga una sola unidad. */
export function pedirListaDeVehiculos() {
  olvidarVehiculo();
  try { sessionStorage.setItem(LLAVE_ELEGIR, "1"); } catch { /* nada */ }
}

function quiereLista() {
  try {
    const si = sessionStorage.getItem(LLAVE_ELEGIR) === "1";
    sessionStorage.removeItem(LLAVE_ELEGIR);
    return si;
  } catch { return false; }
}

function guardarVehiculo(id) {
  try { sessionStorage.setItem(LLAVE_VEHICULO, String(id)); } catch { /* solo en memoria */ }
}

export class PantallaAcceso {
  #raiz;
  #http;
  #sesion;
  #invitado;

  constructor(raiz, { http, sesion, invitado }) {
    this.#raiz = raiz;
    this.#http = http;
    this.#sesion = sesion;
    this.#invitado = invitado;
  }

  /**
   * Resuelve con {tipo: "usuario"|"invitado", idVehiculo}; mientras tanto muestra el inicio de
   * sesión, «Mis vehículos» o el catálogo de invitado.
   */
  async obtenerAcceso() {
    let aviso = tomarAviso();
    let catalogo = location.hash === "#invitado";
    for (;;) {
      const inv = this.#invitado.obtener();
      if (inv) return { tipo: "invitado", idVehiculo: this.#cerrar(inv.id_vehiculo, false) };
      if (this.#sesion.obtener()) return { tipo: "usuario", idVehiculo: await this.obtenerVehiculo() };
      if (catalogo) {
        const id = await this.#catalogoInvitado(aviso);
        if (id) return { tipo: "invitado", idVehiculo: this.#cerrar(id, false) };
        catalogo = false;   // «Tengo cuenta»: volver al inicio de sesión
      } else {
        catalogo = (await this.#iniciarSesion(aviso)) === "catalogo";
      }
      aviso = null;
    }
  }

  /** Con sesión iniciada: id del vehículo elegido en «Mis vehículos». */
  async obtenerVehiculo() {
    let mostrarLista = quiereLista();
    for (;;) {
      if (!this.#sesion.obtener()) return this.obtenerAcceso().then((a) => a.idVehiculo);
      let unidades;
      try {
        unidades = await this.#unidades();
      } catch (error) {
        if (error?.status === 401) { this.#sesion.borrar(); continue; }
        await this.#mostrarError(error?.message ?? "No se pudo consultar tus vehículos.");
        continue;
      }
      const guardado = vehiculoGuardado();
      if (guardado && unidades.some((u) => u.id_vehiculo === guardado)) return this.#cerrar(guardado);
      if (!guardado && !mostrarLista && unidades.length === 1 && this.#sesion.obtener().usuario.rol === "USUARIO") {
        return this.#cerrar(unidades[0].id_vehiculo);
      }
      const elegido = await this.#elegir(unidades);
      if (elegido) return this.#cerrar(elegido);
      mostrarLista = false;   // tras «Salir» y volver a entrar, se aplica la regla normal
    }
  }

  #cerrar(id, recordar = true) {
    if (recordar) guardarVehiculo(id);
    this.#raiz.hidden = true;
    delete document.body.dataset.modo;
    return id;
  }

  #mostrar(...hijos) {
    document.body.dataset.modo = "acceso";
    document.getElementById("nombre-vehiculo").textContent = "";
    this.#raiz.hidden = false;
    this.#raiz.replaceChildren(crear("div", { clase: "acceso-tarjeta" }, hijos));
  }

  async #unidades() {
    const { usuario } = this.#sesion.obtener();
    if (usuario.rol === "ADMIN") {
      const { datos } = await this.#http.get(`${ENDPOINTS.unidadesAdmin()}?limite=100`);
      return Array.isArray(datos?.elementos) ? datos.elementos : [];
    }
    const { datos } = await this.#http.get(ENDPOINTS.misVehiculos());
    return Array.isArray(datos) ? datos : [];
  }

  // ------------------------------ inicio de sesión ------------------------------
  #iniciarSesion(aviso) {
    return new Promise((resolver) => {
      const email = crear("input", { clase: "form-control mb-2", attrs: { id: "acceso-email", type: "email", autocomplete: "username", maxlength: "120", required: "" } });
      const password = crear("input", { clase: "form-control", attrs: { id: "acceso-password", type: "password", autocomplete: "current-password", maxlength: "128", required: "" } });
      const error = crear("p", { clase: "acceso-error", attrs: { role: "alert" } });
      const enviar = crear("button", { clase: "btn btn-primary w-100", texto: "Entrar", attrs: { type: "submit", id: "acceso-entrar" } });
      const form = crear("form", { attrs: { novalidate: "" } }, [
        crear("label", { clase: "form-label", texto: "Correo", attrs: { for: "acceso-email" } }), email,
        crear("label", { clase: "form-label", texto: "Contraseña", attrs: { for: "acceso-password" } }), password,
        error, enviar,
      ]);
      form.addEventListener("submit", async (e) => {
        e.preventDefault();
        error.textContent = "";
        if (!email.checkValidity() || !password.value) { error.textContent = "Escribe tu correo y tu contraseña."; return; }
        enviar.disabled = true;
        try {
          const { datos } = await this.#http.post(ENDPOINTS.login(), { email: email.value.trim(), password: password.value });
          password.value = "";
          this.#sesion.guardar(datos);
          olvidarVehiculo();
          resolver("sesion");
        } catch (ex) {
          error.textContent = ex.message;
        } finally {
          password.value = "";
          enviar.disabled = false;
        }
      });
      const probar = crear("button", { clase: "btn btn-outline-light w-100", attrs: { type: "button", id: "acceso-invitado" } },
        [icono("stopwatch"), document.createTextNode(" Probar una unidad como invitado (5 min)")]);
      probar.addEventListener("click", () => resolver("catalogo"));
      this.#mostrar(
        ...(aviso ? [crear("p", { clase: "acceso-aviso", texto: aviso, attrs: { role: "status" } })] : []),
        crear("h2", {}, [icono("person-lock"), document.createTextNode(" Iniciar sesión")]),
        crear("p", { clase: "acceso-nota", texto: "Entra con la cuenta que te dio tu proveedor para controlar tus vehículos." }),
        form,
        crear("div", { clase: "acceso-separador", texto: "o" }),
        probar,
      );
      email.focus();
    });
  }

  // ------------------------------ Mis vehículos ------------------------------
  #elegir(unidades) {
    return new Promise((resolver) => {
      const { usuario } = this.#sesion.obtener();
      const esAdmin = usuario.rol === "ADMIN";
      const lista = crear("ul", { clase: "lista-unidades", attrs: { id: "lista-unidades" } });
      if (!unidades.length) {
        lista.append(crear("li", { clase: "unidad-vacia", texto: esAdmin
          ? "No hay unidades registradas. Regístralas en Administración."
          : "Aún no tienes vehículos asignados. Pide a tu proveedor que te asigne tu unidad." }));
      }
      for (const u of unidades) {
        const controlar = crear("button", { clase: "btn btn-primary btn-sm", attrs: { type: "button", "data-unidad": String(u.id_vehiculo) } },
          [icono("joystick"), document.createTextNode(" Controlar")]);
        controlar.addEventListener("click", () => resolver(u.id_vehiculo));
        const acciones = [controlar];
        const notas = [];
        const estadoEl = crear("span", { clase: "unidad-estado" });
        if (esAdmin) {
          if (u.estado_comercial === "ASIGNADO") notas.push(`Cliente: ${u.propietario ?? "—"} · solo con su autorización de soporte`);
        } else {
          notas.push(u.soporte_vigente ? "Soporte técnico autorizado" : "Soporte técnico no autorizado");
          const soporte = crear("button", { clase: "btn btn-outline-light btn-sm", attrs: { type: "button" } },
            [icono(u.soporte_vigente ? "shield-x" : "shield-check"), document.createTextNode(u.soporte_vigente ? " Revocar soporte" : " Autorizar soporte 1 h")]);
          soporte.addEventListener("click", async () => {
            soporte.disabled = true;
            try {
              const ruta = `${ENDPOINTS.misVehiculos()}/${u.id_vehiculo}/soporte${u.soporte_vigente ? "/revocar" : ""}`;
              const { datos } = await this.#http.post(ruta, u.soporte_vigente ? undefined : { minutos: 60 }, { autenticado: true });
              u.soporte_vigente = !u.soporte_vigente;
              const hasta = fechaServidor(datos?.expira_en);
              aviso.textContent = u.soporte_vigente
                ? `Soporte autorizado hasta las ${formatoHora(hasta)}. El administrador podrá ver y operar esta unidad.`
                : "Soporte revocado: el administrador ya no puede operar tu unidad.";
              estadoEl.textContent = u.soporte_vigente ? "Soporte técnico autorizado" : "Soporte técnico no autorizado";
              soporte.replaceChildren(icono(u.soporte_vigente ? "shield-x" : "shield-check"),
                document.createTextNode(u.soporte_vigente ? " Revocar soporte" : " Autorizar soporte 1 h"));
            } catch (ex) {
              aviso.textContent = ex.message;
            } finally {
              soporte.disabled = false;
            }
          });
          acciones.push(soporte);
        }
        lista.append(crear("li", { clase: "unidad" }, [
          crear("div", { clase: "unidad-datos" }, [
            crear("strong", { texto: u.nombre }),
            crear("span", { texto: [u.modelo_comercial, u.numero_serie].filter(Boolean).join(" · ") || "Sin modelo" }),
            estadoEl,
          ]),
          crear("div", { clase: "unidad-acciones" }, acciones),
        ]));
        estadoEl.textContent = [esAdmin ? ESTADOS[u.estado_comercial] ?? u.estado_comercial : null, ...notas].filter(Boolean).join(" · ");
      }
      const aviso = crear("p", { clase: "acceso-aviso", attrs: { role: "status", "aria-live": "polite" } });
      const salir = crear("button", { clase: "btn btn-outline-warning btn-sm", attrs: { type: "button", id: "acceso-salir" } },
        [icono("box-arrow-right"), document.createTextNode(" Salir")]);
      salir.addEventListener("click", async () => {
        await this.#http.post(ENDPOINTS.logout(), undefined, { autenticado: true }).catch(() => {});
        this.#sesion.borrar();
        olvidarVehiculo();
        resolver(null);
      });
      const pie = [salir];
      if (esAdmin) pie.unshift(crear("a", { clase: "btn btn-outline-light btn-sm", texto: "Administración", attrs: { href: "./admin.html" } }));
      this.#mostrar(
        crear("h2", {}, [icono("truck"), document.createTextNode(esAdmin ? " Unidades" : " Mis vehículos")]),
        crear("p", { clase: "acceso-nota", texto: `${usuario.nombre} · ${esAdmin ? "Administrador" : "Comprador"}` }),
        lista, aviso, crear("div", { clase: "acceso-pie" }, pie),
      );
    });
  }

  // ------------------------------ catálogo de invitado ------------------------------
  /** Unidades en exhibición (público). Resuelve con el id reservado o null para volver al inicio. */
  #catalogoInvitado(aviso) {
    return new Promise((resolver) => {
      const lista = crear("ul", { clase: "lista-unidades", attrs: { id: "lista-exhibicion", "aria-busy": "true" } },
        [crear("li", { clase: "unidad-vacia", texto: "Cargando unidades en exhibición…" })]);
      const estado = crear("p", { clase: "acceso-aviso", texto: aviso ?? "", attrs: { role: "status", "aria-live": "polite" } });
      const actualizar = crear("button", { clase: "btn btn-outline-light btn-sm", attrs: { type: "button" } },
        [icono("arrow-clockwise"), document.createTextNode(" Actualizar")]);
      const volver = crear("button", { clase: "btn btn-outline-light btn-sm", attrs: { type: "button", id: "invitado-volver" } },
        [icono("person-lock"), document.createTextNode(" Tengo cuenta")]);
      volver.addEventListener("click", () => {
        if (location.hash === "#invitado") history.replaceState(null, "", location.pathname + location.search);
        resolver(null);
      });

      const cargar = async () => {
        lista.setAttribute("aria-busy", "true");
        try {
          const { datos } = await this.#http.get(ENDPOINTS.exhibicion());
          const unidades = Array.isArray(datos) ? datos : [];
          lista.replaceChildren();
          if (!unidades.length) lista.append(crear("li", { clase: "unidad-vacia", texto: "Por ahora no hay unidades en exhibición." }));
          for (const u of unidades) lista.append(this.#tarjetaExhibicion(u, estado, resolver));
        } catch (ex) {
          lista.replaceChildren(crear("li", { clase: "unidad-vacia", texto: ex.message }));
        } finally {
          lista.removeAttribute("aria-busy");
        }
      };
      actualizar.addEventListener("click", cargar);
      this.#mostrar(
        crear("h2", {}, [icono("shop-window"), document.createTextNode(" Prueba una unidad")]),
        crear("p", { clase: "acceso-nota", texto: "Sin cuenta: tienes 5 minutos con una unidad en exhibición. "
          + "Solo una persona a la vez por unidad; VELOCIDAD y DEMO no están disponibles. Al terminar el tiempo la unidad se detiene sola." }),
        lista, estado, crear("div", { clase: "acceso-pie" }, [actualizar, volver]),
      );
      cargar();
    });
  }

  #tarjetaExhibicion(u, estado, resolver) {
    const imagen = typeof u.imagen === "string" && u.imagen.startsWith("assets/")
      ? crear("img", { clase: "unidad-imagen", attrs: { src: `./${u.imagen}`, alt: "", width: "56", height: "56" } })
      : crear("span", { clase: "unidad-imagen" }, [icono("truck")]);
    const probar = crear("button", { clase: "btn btn-success btn-sm", attrs: { type: "button", "data-exhibicion": String(u.id_vehiculo) } },
      [icono("play-fill"), document.createTextNode(" Probar 5 minutos")]);
    if (u.ocupada) {
      probar.disabled = true;
      probar.replaceChildren(icono("hourglass-split"), document.createTextNode(" Ocupada"));
    }
    probar.addEventListener("click", async () => {
      probar.disabled = true;
      estado.textContent = "Reservando la unidad…";
      try {
        const { datos } = await this.#http.post(ENDPOINTS.sesionInvitado(), { id_vehiculo: u.id_vehiculo });
        this.#invitado.guardar({
          token: datos.token,
          expira_en: datos.expira_en,
          usuario: { nombre: "Invitado", rol: "INVITADO" },
          id_vehiculo: datos.id_vehiculo,
          codigos: (datos.comandos_permitidos ?? []).map((c) => c.codigo).filter(Number.isInteger),
        });
        if (location.hash === "#invitado") history.replaceState(null, "", `${location.pathname}${location.search}#control`);
        resolver(datos.id_vehiculo);
      } catch (ex) {
        estado.textContent = ex.message;
        probar.disabled = false;
      }
    });
    const libre = Number.isInteger(u.segundos_para_liberar) && u.ocupada
      ? `Ocupada · se libera en ${Math.max(1, Math.ceil(u.segundos_para_liberar / 60))} min` : "Disponible";
    return crear("li", { clase: "unidad" }, [
      imagen,
      crear("div", { clase: "unidad-datos" }, [
        crear("strong", { texto: u.nombre }),
        crear("span", { texto: u.modelo_comercial ?? "" }),
        ...(u.descripcion ? [crear("span", { texto: u.descripcion })] : []),
        crear("span", { clase: u.ocupada ? "unidad-ocupada" : "unidad-libre", texto: libre }),
      ]),
      crear("div", { clase: "unidad-acciones" }, [probar]),
    ]);
  }

  #mostrarError(mensaje) {
    return new Promise((resolver) => {
      const reintentar = crear("button", { clase: "btn btn-primary btn-sm", texto: "Reintentar", attrs: { type: "button" } });
      reintentar.addEventListener("click", () => resolver());
      this.#mostrar(crear("h2", {}, [icono("wifi-off"), document.createTextNode(" Sin conexión")]),
        crear("p", { clase: "acceso-error", texto: mensaje }), reintentar);
    });
  }
}

