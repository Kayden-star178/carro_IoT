// Unidades físicas: registro, estado comercial, asignación, clave del ESP8266 y baja lógica.
import { crear } from "../utils/dom.js";
import { boton, chip, chipEstado, confirmar, fechaHora, formulario, mostrarSecreto, paginador, tabla } from "./ui.js";

const LIMITE = 20;
const ESTADOS_EDITABLES = [["DISPONIBLE", "Disponible (para vender)"], ["EXHIBICION", "Exhibición (invitados)"], ["INACTIVO", "Inactiva (fuera de servicio)"]];
const PATRON_SERIE = "^[A-Za-z0-9][A-Za-z0-9_\\-]*$";   // "-" escapado (bandera v)

export class SeccionUnidades {
  #api;
  #avisos;
  #tabla;
  #pag;
  #detalle;
  #buscar;
  #estado;
  #modelo;
  #desde = 0;
  #abierta = null;

  constructor(raiz, { api, avisos }) {
    this.#api = api;
    this.#avisos = avisos;
    this.#buscar = crear("input", { clase: "form-control form-control-sm", attrs: { type: "search", placeholder: "Buscar serie o nombre", maxlength: "60", "aria-label": "Buscar" } });
    this.#estado = crear("select", { clase: "form-select form-select-sm", attrs: { "aria-label": "Estado" } });
    for (const [v, t] of [["", "Todos los estados"], ["DISPONIBLE", "Disponibles"], ["ASIGNADO", "Asignadas"], ["EXHIBICION", "En exhibición"], ["INACTIVO", "Inactivas"]]) {
      this.#estado.append(crear("option", { texto: t, attrs: { value: v } }));
    }
    this.#modelo = crear("select", { clase: "form-select form-select-sm", attrs: { "aria-label": "Modelo" } });
    let espera;
    this.#buscar.addEventListener("input", () => { clearTimeout(espera); espera = setTimeout(() => this.cargar(0), 350); });
    this.#estado.addEventListener("change", () => this.cargar(0));
    this.#modelo.addEventListener("change", () => this.cargar(0));
    this.#tabla = crear("div");
    this.#pag = crear("div");
    this.#detalle = crear("section", { clase: "detalle-admin", attrs: { "aria-live": "polite" } });
    raiz.replaceChildren(
      crear("div", { clase: "barra-seccion" }, [
        crear("h2", { texto: "Unidades" }),
        boton("Registrar unidad", { icon: "plus-lg", clase: "btn-primary", alHacer: () => this.#registrar() }),
      ]),
      crear("div", { clase: "filtros" }, [this.#buscar, this.#estado, this.#modelo]),
      this.#tabla, this.#pag, this.#detalle,
    );
  }

  async #modelos() {
    return this.#api.get("/admin/modelos");
  }

  async cargar(desde = this.#desde) {
    this.#desde = desde;
    try {
      if (this.#modelo.options.length === 0) {
        this.#modelo.append(crear("option", { texto: "Todos los modelos", attrs: { value: "" } }));
        for (const m of await this.#modelos()) this.#modelo.append(crear("option", { texto: m.nombre, attrs: { value: String(m.id_modelo) } }));
      }
      const r = await this.#api.get("/admin/unidades", {
        estado: this.#estado.value, id_modelo: this.#modelo.value, buscar: this.#buscar.value.trim(), limite: LIMITE, desde,
      });
      tabla(this.#tabla, [
        { titulo: "Serie", valor: (u) => u.numero_serie ?? "—", clase: "font-monospace" },
        { titulo: "Nombre", valor: (u) => u.nombre },
        { titulo: "Modelo", valor: (u) => u.modelo_comercial ?? "Sin modelo" },
        { titulo: "Estado", valor: (u) => chipEstado(u.estado_comercial) },
        { titulo: "Cliente", valor: (u) => u.propietario ?? "—" },
        { titulo: "Clave ESP", valor: (u) => chip(u.tiene_clave_dispositivo ? "Sí" : "No", u.tiene_clave_dispositivo ? "ok" : "aviso") },
      ], r.elementos, { vacio: "No hay unidades con ese filtro.", alElegir: (u) => this.abrir(u.id_vehiculo) });
      paginador(this.#pag, { total: r.total, limite: LIMITE, desde, alCambiar: (d) => this.cargar(d) });
      if (this.#abierta) await this.abrir(this.#abierta, false);
    } catch (e) {
      this.#avisos.mostrar(e.message, "error");
    }
  }

  async abrir(id, desplazar = true) {
    try {
      const [u, historial] = await Promise.all([
        this.#api.get(`/admin/unidades/${id}`), this.#api.get(`/admin/unidades/${id}/asignaciones`),
      ]);
      this.#abierta = id;
      const baja = Boolean(u.eliminado_en);
      const acciones = baja ? [] : [
        boton("Editar", { icon: "pencil", alHacer: () => this.#editar(u) }),
        boton(u.id_propietario ? "Reasignar" : "Asignar a cliente", { icon: "person-check", clase: "btn-primary", alHacer: () => this.#asignar(u) }),
        ...(u.id_propietario ? [boton("Liberar", { icon: "person-dash", alHacer: () => this.#liberar(u) })] : []),
        boton(u.tiene_clave_dispositivo ? "Regenerar clave ESP" : "Generar clave ESP", { icon: "key", alHacer: () => this.#clave(u) }),
        boton("Dar de baja", { icon: "archive", clase: "btn-outline-danger", alHacer: () => this.#baja(u) }),
      ];
      const hist = crear("div");
      tabla(hist, [
        { titulo: "Cliente", valor: (a) => `${a.usuario ?? "—"} · ${a.email ?? ""}` },
        { titulo: "Desde", valor: (a) => fechaHora(a.inicio) },
        { titulo: "Hasta", valor: (a) => (a.fin ? fechaHora(a.fin) : "Vigente") },
        { titulo: "Motivo", valor: (a) => a.motivo_fin ?? "—" },
        { titulo: "Asignó", valor: (a) => a.asignado_por_nombre ?? "—" },
      ], historial, { vacio: "Nunca se ha asignado." });

      const dato = (t, v) => crear("div", {}, [crear("dt", { texto: t }), crear("dd", {}, [v instanceof Node ? v : document.createTextNode(v ?? "—")])]);
      this.#detalle.replaceChildren(
        crear("div", { clase: "barra-seccion" }, [
          crear("h3", { texto: `${u.nombre} · ${u.numero_serie ?? "sin serie"}` }),
          crear("div", { clase: "d-flex gap-2 flex-wrap" }, [...acciones,
            boton("", { icon: "x-lg", titulo: "Cerrar", alHacer: () => { this.#abierta = null; this.#detalle.replaceChildren(); } })]),
        ]),
        crear("dl", { clase: "datos-unidad" }, [
          dato("Estado", baja ? chip("Dada de baja", "mal") : chipEstado(u.estado_comercial)),
          dato("Modelo", u.modelo_comercial ?? "Sin modelo"),
          dato("Cliente", u.propietario ? `${u.propietario} (${u.propietario_email})` : "—"),
          dato("Microcontrolador", u.microcontrolador),
          dato("Registro", fechaHora(u.fecha_registro)),
          dato("Identificador", String(u.id_vehiculo)),
        ]),
        crear("h4", { clase: "h6 mt-3", texto: "Historial de clientes" }), hist,
      );
      if (desplazar) this.#detalle.scrollIntoView({ behavior: "smooth", block: "nearest" });
    } catch (e) {
      this.#avisos.mostrar(e.message, "error");
    }
  }

  async #registrar() {
    let modelos;
    try { modelos = (await this.#modelos()).filter((m) => m.activo && m.capacidades > 0); }
    catch (e) { this.#avisos.mostrar(e.message, "error"); return; }
    if (!modelos.length) { this.#avisos.mostrar("Primero crea un modelo activo con capacidades.", "error"); return; }
    const u = await formulario({
      titulo: "Registrar unidad", icon: "plus-lg", textoBoton: "Registrar",
      nota: "Recibe una copia de las capacidades de su modelo como catálogo de comandos.",
      campos: [
        { nombre: "id_modelo", etiqueta: "Modelo", tipo: "select", opciones: modelos.map((m) => [m.id_modelo, m.nombre]) },
        { nombre: "numero_serie", etiqueta: "Número de serie", requerido: true, minlength: 3, maxlength: 40, pattern: PATRON_SERIE, placeholder: "EXC-0003" },
        { nombre: "nombre", etiqueta: "Nombre", requerido: true, minlength: 2, maxlength: 80 },
        { nombre: "descripcion", etiqueta: "Descripción", tipo: "textarea", maxlength: 255 },
        { nombre: "microcontrolador", etiqueta: "Microcontrolador", valor: "ESP8266", maxlength: 50 },
        { nombre: "estado_comercial", etiqueta: "Estado inicial", tipo: "select", valor: "DISPONIBLE", opciones: ESTADOS_EDITABLES },
      ],
      enviar: (d) => this.#api.post("/admin/unidades", { ...d, id_modelo: Number(d.id_modelo) }),
    });
    if (u) { this.#avisos.mostrar("Unidad registrada."); this.#abierta = u.id_vehiculo; this.cargar(0); }
  }

  async #editar(u) {
    const ok = await formulario({
      titulo: `Editar · ${u.numero_serie ?? u.nombre}`,
      nota: u.id_propietario ? "La unidad está asignada: para cambiar su estado primero libérala." : "Sacarla de Exhibición termina la sesión del invitado que la use.",
      campos: [
        { nombre: "numero_serie", etiqueta: "Número de serie", valor: u.numero_serie, minlength: 3, maxlength: 40, pattern: PATRON_SERIE },
        { nombre: "nombre", etiqueta: "Nombre", valor: u.nombre, requerido: true, minlength: 2, maxlength: 80 },
        { nombre: "descripcion", etiqueta: "Descripción", tipo: "textarea", valor: u.descripcion, maxlength: 255 },
        { nombre: "microcontrolador", etiqueta: "Microcontrolador", valor: u.microcontrolador, maxlength: 50 },
        ...(u.id_propietario ? [] : [{ nombre: "estado_comercial", etiqueta: "Estado", tipo: "select", valor: u.estado_comercial, opciones: ESTADOS_EDITABLES }]),
      ],
      enviar: (d) => this.#api.post(`/admin/unidades/${u.id_vehiculo}/actualizar`, d),
    });
    if (ok) { this.#avisos.mostrar("Unidad actualizada."); this.cargar(); }
  }

  async #asignar(u) {
    let clientes;
    try { clientes = (await this.#api.get("/admin/usuarios", { rol: "USUARIO", limite: 100 })).elementos.filter((c) => c.activo); }
    catch (e) { this.#avisos.mostrar(e.message, "error"); return; }
    if (!clientes.length) { this.#avisos.mostrar("No hay cuentas de Usuario activas. Crea una en Cuentas.", "error"); return; }
    const ok = await formulario({
      titulo: `${u.id_propietario ? "Reasignar" : "Asignar"} · ${u.numero_serie ?? u.nombre}`, icon: "person-check", textoBoton: "Asignar",
      nota: u.id_propietario ? `El cliente actual (${u.propietario}) perderá el acceso de inmediato y su autorización de soporte se revoca.` : "El cliente verá la unidad en «Mis vehículos».",
      campos: [{ nombre: "id_usuario", etiqueta: "Cliente", tipo: "select",
        opciones: clientes.filter((c) => c.id_usuario !== u.id_propietario).map((c) => [c.id_usuario, `${c.nombre} · ${c.email}`]) }],
      enviar: (d) => this.#api.post(`/admin/unidades/${u.id_vehiculo}/asignar`, { id_usuario: Number(d.id_usuario) }),
    });
    if (ok) { this.#avisos.mostrar("Unidad asignada."); this.cargar(); }
  }

  async #liberar(u) {
    if (!await confirmar({ titulo: "Liberar unidad", textoBoton: "Liberar",
      mensaje: `${u.propietario} dejará de ver y controlar ${u.nombre}. La unidad vuelve a Disponible.` })) return;
    await this.#ejecutar(() => this.#api.post(`/admin/unidades/${u.id_vehiculo}/liberar`), "Unidad liberada.");
  }

  async #clave(u) {
    if (u.tiene_clave_dispositivo && !await confirmar({ titulo: "Regenerar clave del ESP8266", peligro: true, textoBoton: "Regenerar",
      mensaje: "La clave actual dejará de funcionar: el ESP8266 se desconectará hasta que cargues la nueva en su firmware." })) return;
    try {
      const r = await this.#api.post(`/admin/unidades/${u.id_vehiculo}/clave-dispositivo`);
      await mostrarSecreto({ titulo: `Clave del ESP8266 · ${u.numero_serie ?? u.nombre}`, secreto: r.clave,
        aviso: "Se muestra UNA sola vez: el servidor solo guarda su hash. Cópiala ahora al firmware (X-Device-Key). No la publiques ni la subas a GitHub." });
      this.cargar();
    } catch (e) {
      this.#avisos.mostrar(e.message, "error");
    }
  }

  async #baja(u) {
    const serie = u.numero_serie ?? String(u.id_vehiculo);
    if (!await confirmar({ titulo: "Dar de baja", peligro: true, textoBoton: "Dar de baja", escribir: serie,
      mensaje: "La unidad queda inactiva y sin cliente; se cierran su soporte y su sesión de invitado. Su historial, comandos y DEMO se CONSERVAN (no se borra nada)." })) return;
    this.#abierta = null;
    this.#detalle.replaceChildren();
    await this.#ejecutar(() => this.#api.post(`/admin/unidades/${u.id_vehiculo}/baja`), "Unidad dada de baja; su historial se conserva.");
  }

  async #ejecutar(accion, mensaje) {
    try {
      await accion();
      this.#avisos.mostrar(mensaje);
      await this.cargar();
    } catch (e) {
      this.#avisos.mostrar(e.message, "error");
    }
  }
}
