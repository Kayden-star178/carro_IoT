// Vista GEMELO dentro de Control: visor 3D, modo DEMO/REAL, cuatro entradas (una activa), calibración,
// indicadores y último comando. En REAL usa el CommandService ÚNICO de Control (mismas reglas de envío).
import { CONFIG } from "../config.js";
import { Catalogo } from "../domain/catalogo.js";
import { ESTADO_ENVIO } from "../domain/command-service.js";
import { ESTADO_WS } from "../ws/socket-client.js";
import { $ } from "../utils/dom.js";
import { EstadoGemelo, VELOCIDADES } from "../gemelo/cinematica.js";
import { DespachadorGemelo, MODOS, ENTRADAS, leerCalibracion, guardarCalibracion } from "../gemelo/despachador.js";

export class VistaGemelo {
  #api; #auth; #socket; #comandos; #actividad; #obtenerCatalogo;
  #visor = null; #modelo = null; #THREE = null; #aplicarPose = null;
  #estado = new EstadoGemelo();
  #despachador;
  #catalogo = () => this.#obtenerCatalogo?.() ?? new Catalogo();
  #entradas = {};
  #activa = false;
  #esperasStop = [];
  #ultimaSolicitud = null;

  constructor({ api, auth, socket, comandos, actividad, catalogo }) {
    this.#api = api; this.#auth = auth; this.#socket = socket; this.#comandos = comandos; this.#actividad = actividad;
    this.#obtenerCatalogo = catalogo;          // el de Control: sin peticiones extra a la API
    this.#despachador = new DespachadorGemelo({
      estado: this.#estado,
      enviarReal: (nombre, fuente) => {
        const c = this.#catalogo().porNombre(nombre);
        if (!c) { this.#actividad.agregar(`Gemelo: ${nombre} no está en el catálogo.`, "error"); return; }
        this.#ultimaSolicitud = { nombre, t: performance.now() };
        this.#comandos.enviar(c.codigo, `gemelo-${fuente}`);
      },
      detenerReal: (fuente) => this.#detenerReal(fuente),
    });
  }

  async iniciar() {
    const calib = leerCalibracion();
    if (calib) this.#estado.setVelocidades(calib);
    this.#despachador.setContexto({ sesion: this.#auth.tieneClave, calibrado: Boolean(calib), wss: this.#socket.estado === ESTADO_WS.EN_LINEA });
    this.#socket.on("estado", (e) => this.#despachador.setContexto({ wss: e.estado === ESTADO_WS.EN_LINEA }));
    this.#socket.on("evento", (e) => {
      const r = this.#despachador.alEvento(e);
      if (r === "animado" && e.tipo === "movimiento_individual" && this.#ultimaSolicitud?.nombre === e.comando) {
        $("#gm-latencia").textContent = `${Math.round(performance.now() - this.#ultimaSolicitud.t)} ms (solicitud → evento)`;
        this.#ultimaSolicitud = null;
      }
    });
    this.#comandos.on("estado", (e) => this.#alEstadoEnvio(e));
    this.#despachador.on("ultimo", (u) => this.#mostrarUltimo(u));
    this.#despachador.on("cambio", () => this.#refrescar());
    this.#despachador.on("aviso", (a) => this.#actividad.agregar(`Gemelo: ${a.texto}`, a.nivel === "error" ? "error" : a.nivel === "aviso" ? "info" : "info"));
    this.#enlazar();
    this.#mostrarCalibracion(calib);
    // Si la vista ya estaba abierta, la entrada activa se reactiva con el catálogo real de Control.
    if (this.#activa) this.#entradas[this.#despachador.entrada]?.activar();
    this.#refrescar();
  }

  /** Se llama al entrar a la vista: carga Three.js y el modelo solo cuando hace falta. */
  async activar() {
    this.#activa = true;
    if (!this.#visor) await this.#crearVisor();
    this.#visor?.iniciar();
    await this.#activarEntrada(this.#despachador.entrada);
  }

  desactivar() {
    if (!this.#activa) return;
    this.#activa = false;
    this.#entradas[this.#despachador.entrada]?.desactivar();
    this.#despachador.detener("salir de la vista Gemelo");
    this.#visor?.detener();
  }

  // ------------------------------------------------------------------ visor
  async #crearVisor() {
    const carga = $("#gm-carga");
    carga.hidden = false;
    carga.textContent = "Cargando gemelo 3D…";
    try {
      const [{ Visor, THREE }, modelo] = await Promise.all([import("../gemelo/visor.js"), import("../gemelo/modelo.js")]);
      this.#THREE = THREE;
      this.#aplicarPose = modelo.aplicarPose;
      this.#visor = new Visor($("#gm-escena"));
      this.#visor.escena.background = new THREE.Color(0x0f1b22);
      this.#modelo = modelo.construirModelo(THREE);
      this.#visor.agregar(this.#modelo.raiz);
      this.#visor.alCuadro = (dt) => this.#cuadro(dt);
      carga.hidden = true;
    } catch (e) {
      carga.textContent = `No se pudo cargar el gemelo 3D: ${e.message}`;
      this.#actividad.agregar(`Gemelo: error al cargar el visor (${e.message}).`, "error");
    }
  }

  #cuadro(dt) {
    this.#estado.paso(dt);
    this.#aplicarPose(this.#THREE, this.#modelo, this.#estado.pose);
    const p = this.#estado.pose;
    $("#gm-pose").textContent = `x ${p.x.toFixed(0)} mm · z ${p.z.toFixed(0)} mm · rumbo ${((p.rumbo * 180) / Math.PI).toFixed(0)}° · cabina ${p.giroCabina.toFixed(0)}° · brazo ${p.brazoPrincipal.toFixed(0)}°`;
    $("#gm-fps").textContent = String(this.#visor.fps);
    if (this.#estado.ultimoTope) { $("#gm-tope").textContent = `Tope: ${this.#estado.ultimoTope}`; this.#estado.ultimoTope = ""; }
  }

  // ------------------------------------------------------------------ entradas
  async #activarEntrada(nombre) {
    if (!this.#entradas[nombre]) {
      const panel = $(`#gm-panel-${nombre}`);
      const comunes = {
        solicitar: (comando) => {
          const r = this.#despachador.solicitar(comando, nombre);
          if (!r.ok) $("#gm-estado").textContent = r.motivo;
        },
        registrar: (t, n) => this.#actividad.agregar(t, n),
        catalogo: () => this.#catalogo(),
        auth: this.#auth,
        idVehiculo: this.#api.idVehiculo,
      };
      const m = await import("../gemelo/entradas.js");
      const Clase = { joystick: m.EntradaJoystick, gestos: m.EntradaGestos, giroscopio: m.EntradaGiroscopio, voz: m.EntradaVoz }[nombre];
      this.#entradas[nombre] = new Clase(panel, comunes);
    }
    for (const n of ENTRADAS) $(`#gm-panel-${n}`).hidden = n !== nombre;
    this.#entradas[nombre].activar();
  }

  async #cambiarEntrada(nombre) {
    const anterior = this.#despachador.entrada;
    if (!this.#despachador.cambiarEntrada(nombre)) return;     // pide STOP
    this.#entradas[anterior]?.desactivar();
    await this.#activarEntrada(nombre);
    this.#actividad.agregar(`Gemelo: entrada activa ${nombre} (se pidió STOP al cambiar).`, "info");
  }

  // ------------------------------------------------------------------ REAL
  #detenerReal(fuente) {
    if (!this.#auth.tieneClave) return Promise.resolve(false);
    return new Promise((resolver) => {
      const espera = { resolver, reloj: setTimeout(() => { this.#esperasStop = this.#esperasStop.filter((x) => x !== espera); resolver(false); }, CONFIG.HTTP_TIMEOUT_MS + 1000) };
      this.#esperasStop.push(espera);
      this.#comandos.detener(`gemelo-${fuente}`);
    });
  }

  #alEstadoEnvio(e) {
    if (!String(e.fuente ?? "").startsWith("gemelo-")) return;
    const esStop = e.comando === "DETENER" || e.comando === "CANCELAR DEMO" || e.codigo === this.#catalogo().detener?.codigo;
    if (esStop && (e.estado === ESTADO_ENVIO.ACEPTADO || e.estado === ESTADO_ENVIO.ERROR || e.estado === ESTADO_ENVIO.RECHAZADO)) {
      for (const x of this.#esperasStop.splice(0)) { clearTimeout(x.reloj); x.resolver(e.estado === ESTADO_ENVIO.ACEPTADO); }
    }
    if (e.estado === ESTADO_ENVIO.ACEPTADO || e.estado === ESTADO_ENVIO.ERROR || e.estado === ESTADO_ENVIO.RECHAZADO) {
      this.#despachador.alResultadoHttp({ comando: e.comando, aceptado: e.estado === ESTADO_ENVIO.ACEPTADO, mensaje: e.mensaje ?? e.error?.message });
    }
  }

  // ------------------------------------------------------------------ interfaz
  #enlazar() {
    $("#gm-detener").addEventListener("click", () => this.#despachador.detener("botón DETENER"));
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && document.body.dataset.vista === "gemelo" && !document.querySelector("dialog[open]")) this.#despachador.detener("tecla Escape");
    });
    document.addEventListener("visibilitychange", () => {
      if (document.hidden && this.#activa) {
        this.#entradas[this.#despachador.entrada]?.desactivar();
        if (this.#despachador.habilitado) this.#despachador.habilitar(false);
        this.#despachador.detener("pantalla oculta");
      }
    });
    for (const r of document.querySelectorAll("input[name=gm-modo]")) {
      r.addEventListener("change", () => {
        this.#despachador.setModo(r.value);
        this.#refrescar();
      });
    }
    $("#gm-habilitar").addEventListener("change", (e) => {
      const r = this.#despachador.habilitar(e.target.checked);
      if (!r.ok) { e.target.checked = false; $("#gm-estado").textContent = r.motivo; }
      this.#refrescar();
    });
    for (const r of document.querySelectorAll("input[name=gm-entrada]")) {
      r.addEventListener("change", () => this.#cambiarEntrada(r.value));
    }
    for (const b of document.querySelectorAll("[data-gm-vista]")) b.addEventListener("click", () => this.#visor?.usarVista(b.dataset.gmVista));
    $("#gm-completa").addEventListener("click", () => this.#visor?.pantallaCompleta());
    $("#gm-reiniciar").addEventListener("click", () => { this.#estado.detener(); this.#estado.pose = new EstadoGemelo().pose; });
    $("#gm-form-calibracion").addEventListener("submit", (e) => {
      e.preventDefault();
      const f = new FormData(e.target);
      const c = guardarCalibracion({ avance: f.get("avance"), giro: f.get("giro"), cabina: f.get("cabina"), brazo: f.get("brazo") });
      if (!c) { $("#gm-calibracion-estado").textContent = "Escribe las cuatro velocidades medidas (mayores que 0)."; return; }
      this.#estado.setVelocidades(c);
      this.#despachador.setContexto({ calibrado: true });
      this.#mostrarCalibracion(c);
      this.#actividad.agregar("Gemelo: velocidades calibradas guardadas en este navegador.", "ok");
    });
  }

  #mostrarCalibracion(c) {
    const form = $("#gm-form-calibracion");
    const v = c ?? VELOCIDADES;
    for (const k of ["avance", "giro", "cabina", "brazo"]) form.elements[k].placeholder = String(v[k]);
    if (c) for (const k of ["avance", "giro", "cabina", "brazo"]) form.elements[k].value = String(c[k]);
    $("#gm-calibracion-estado").textContent = c
      ? `Calibrado el ${new Date(c.fecha).toLocaleString("es-MX")}.`
      : "Sin calibrar: se usan velocidades SUPUESTAS y el envío REAL está bloqueado.";
  }

  #mostrarUltimo(u) {
    $("#gm-ultimo").textContent = `${u.comando} · ${u.etapa} · ${u.fuente}`;
  }

  #refrescar() {
    const r = this.#despachador.resumen();
    for (const el of document.querySelectorAll("input[name=gm-modo]")) el.checked = el.value === r.modo;
    for (const el of document.querySelectorAll("input[name=gm-entrada]")) el.checked = el.value === r.entrada;
    const hab = $("#gm-habilitar");
    hab.checked = r.habilitado;
    hab.disabled = r.modo !== MODOS.REAL || !r.requisitos.todos;
    for (const li of document.querySelectorAll("#gm-requisitos li")) li.classList.toggle("cumple", Boolean(r.requisitos[li.dataset.req]));
    const insignia = $("#gm-insignia");
    insignia.textContent = r.modo === MODOS.DEMO ? "DEMO local · sin escritura" : r.habilitado ? "REAL HABILITADO · pose estimada" : "REAL (espejo WSS) · desarmado · pose estimada";
    insignia.dataset.modo = r.modo === MODOS.DEMO ? "demo" : r.habilitado ? "real" : "espejo";
  }
}
