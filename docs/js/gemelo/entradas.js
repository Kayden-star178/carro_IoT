// Adaptadores de las cuatro entradas del gemelo. Cada uno reutiliza los módulos ya probados de su
// práctica (joystick de Control, 5.1 gestos, 5.2 giroscopio, 5.3 voz) y solo entrega comandos a
// `solicitar(comando)`. activar()/desactivar() liberan cámara, micrófono o sensores.
import { Joystick } from "../ui/joystick.js";
import { CONFIG as CONTROL } from "../config.js";
// 5.1 gestos
import { Camara } from "./entradas/gestos/camera.js";
import { RastreadorManos } from "./entradas/gestos/hand-tracker.js";
import { MotorGestos, CONEXIONES } from "./entradas/gestos/gesture-engine.js";
import { ControladorComandos } from "./entradas/gestos/command-controller.js";
// 5.2 giroscopio
import { GestorSensores, anguloPantalla } from "./entradas/giroscopio/sensor-manager.js";
import { MotorOrientacion, FiltroOrientacion, normalizarPantalla } from "./entradas/giroscopio/orientation-engine.js";
import { MotorSacudida, EstimadorGravedad, aceleracionVertical } from "./entradas/giroscopio/shake-engine.js";
import { ControladorSensorial } from "./entradas/giroscopio/command-controller.js";
// 5.3 voz
import { GestorAudio, aWav } from "./entradas/voz/audio-manager.js";
import { ClienteIA } from "./entradas/voz/ai-client.js";
import { ControladorVoz } from "./entradas/voz/command-controller.js";
import { CONFIG as VOZ } from "./entradas/voz/config.js";

const q = (raiz, sel) => raiz.querySelector(sel);
const texto = (el, t) => { if (el) el.textContent = t; };

// ------------------------------------------------------------------ joystick
export class EntradaJoystick {
  #joy; #catalogo; #solicitar; #repeticion = null; #moviendo = false;

  constructor(panel, { catalogo, solicitar }) {
    this.#catalogo = catalogo;
    this.#solicitar = solicitar;
    this.#joy = new Joystick(q(panel, ".joystick"), { zonaNeutra: CONTROL.JOYSTICK_ZONA_NEUTRA, histeresis: CONTROL.JOYSTICK_HISTERESIS });
    this.#joy.on("direccion", (d) => this.#alDireccion(d));
  }

  activar() {
    this.#joy.setDireccionesDisponibles(this.#catalogo().direccionesDisponibles());
    this.#joy.setHabilitado(true);
  }

  desactivar() {
    clearInterval(this.#repeticion);
    this.#joy.setHabilitado(false);
    this.#moviendo = false;
  }

  #alDireccion(direccion) {
    clearInterval(this.#repeticion);
    if (direccion === null) {
      if (this.#moviendo) this.#solicitar("DETENER");
      this.#moviendo = false;
      return;
    }
    const c = this.#catalogo().paraDireccion(direccion);
    if (!c) return;
    this.#moviendo = true;
    this.#solicitar(c.nombre);
    // Movimiento continuo mientras se mantiene (cada orden dura 1 s en el firmware).
    this.#repeticion = setInterval(() => { if (this.#joy.direccion === direccion) this.#solicitar(c.nombre); }, CONTROL.JOYSTICK_REPETIR_MS);
  }
}

// ------------------------------------------------------------------ gestos (cámara)
export class EntradaGestos {
  #panel; #solicitar; #registrar;
  #camara; #rastreador = new RastreadorManos(); #motor = new MotorGestos(); #control = new ControladorComandos();
  #bucle = null; #manos = [];

  constructor(panel, { solicitar, registrar }) {
    this.#panel = panel;
    this.#solicitar = solicitar;
    this.#registrar = registrar;
    this.#camara = new Camara(q(panel, "video"));
    q(panel, "[data-accion=camara]").addEventListener("click", () => this.#iniciar());
    q(panel, "[data-accion=calibrar]").addEventListener("click", () => {
      const r = this.#motor.calibrar(this.#manos, this.#camara.aspecto, true);
      this.#registrar(r.mensaje, r.ok ? "ok" : "info");
    });
    q(panel, "[data-accion=armar]").addEventListener("click", () => {
      if (!this.#motor.calibrado) { this.#registrar("Gestos: calibra primero la mano izquierda abierta.", "info"); return; }
      if (this.#control.armado) this.#desarmar("por la persona usuaria");
      else { this.#control.armar(); this.#estado(); this.#registrar("Gestos armados.", "ok"); }
    });
  }

  activar() { this.#estado(); }

  desactivar() {
    this.#desarmar("cambio de entrada");
    cancelAnimationFrame(this.#bucle);
    this.#bucle = null;
    this.#camara.detener();
    this.#rastreador.cerrar();
    texto(q(this.#panel, ".gm-estado-entrada"), "Cámara apagada.");
  }

  async #iniciar() {
    try {
      texto(q(this.#panel, ".gm-estado-entrada"), "Cargando modelo de manos…");
      await this.#rastreador.cargar();
      await this.#camara.iniciar();
      this.#camara.alTerminar = () => this.desactivar();
      texto(q(this.#panel, ".gm-estado-entrada"), `Cámara activa (${this.#rastreador.delegado}). El video no se graba ni se envía.`);
      const lienzo = q(this.#panel, "canvas");
      const ctx = lienzo.getContext("2d");
      const cuadro = (t) => {
        this.#bucle = requestAnimationFrame(cuadro);
        const r = this.#rastreador.detectar(q(this.#panel, "video"), t);
        if (!r) return;
        this.#manos = r.manos;
        dibujarManos(ctx, lienzo, r.manos);
        const propuesta = this.#motor.interpretar(r.manos, this.#camara.aspecto, true);
        texto(q(this.#panel, ".gm-lectura"), `${propuesta.tipo}${propuesta.comando ? `: ${propuesta.comando}` : ""}`);
        const pedido = this.#control.actualizar(propuesta, t);
        if (pedido) this.#solicitar(pedido.comando);
      };
      this.#bucle = requestAnimationFrame(cuadro);
    } catch (e) {
      texto(q(this.#panel, ".gm-estado-entrada"), `No se pudo iniciar: ${e.message}`);
      this.#registrar(`Gestos: ${e.message}`, "error");
    }
  }

  #desarmar(motivo) {
    const p = this.#control.desarmar(motivo);
    if (p) this.#solicitar(p.comando);
    this.#estado();
  }

  #estado() { texto(q(this.#panel, "[data-accion=armar]"), this.#control.armado ? "Desarmar gestos" : "Armar gestos"); }
}

function dibujarManos(ctx, lienzo, manos) {
  const w = (lienzo.width = lienzo.clientWidth || 320);
  const h = (lienzo.height = lienzo.clientHeight || 240);
  ctx.clearRect(0, 0, w, h);
  for (const m of manos) {
    ctx.strokeStyle = m.lateralidad === "Izquierda" ? "#22c55e" : "#38bdf8";
    ctx.lineWidth = 2;
    ctx.beginPath();
    for (const [a, b] of CONEXIONES) {
      ctx.moveTo((1 - m.puntos[a].x) * w, m.puntos[a].y * h);
      ctx.lineTo((1 - m.puntos[b].x) * w, m.puntos[b].y * h);
    }
    ctx.stroke();
  }
}

// ------------------------------------------------------------------ giroscopio (sensores del teléfono)
export class EntradaGiroscopio {
  #panel; #solicitar; #registrar;
  #sensores; #motor = new MotorOrientacion(); #filtro = new FiltroOrientacion(80);
  #sacudida = new MotorSacudida(); #gravedad = new EstimadorGravedad(300); #control = new ControladorSensorial();
  #lectura = null; #cruda = null; #propuesta = { tipo: "SIN_DATOS", comando: null, motivo: "" };
  #estadoSac = { estado: "REPOSO", deteccion: null, comando: null }; #reloj = null; #activos = false;

  constructor(panel, { solicitar, registrar }) {
    this.#panel = panel;
    this.#solicitar = solicitar;
    this.#registrar = registrar;
    this.#sensores = new GestorSensores({
      alOrientacion: (o) => { this.#cruda = o; this.#lectura = this.#filtro.filtrar(normalizarPantalla(o, anguloPantalla()), o.t); this.#propuesta = this.#motor.interpretar(this.#lectura); this.#ciclo(o.t); },
      alMovimiento: (m) => {
        const r = aceleracionVertical(m, this.#cruda, this.#gravedad, m.t);
        this.#estadoSac = this.#sacudida.procesar(r?.vertical ?? null, m.t);
        this.#ciclo(m.t);
        if (this.#estadoSac.deteccion) this.#estadoSac = { ...this.#estadoSac, deteccion: null, comando: null };
      },
    });
    q(panel, "[data-accion=sensores]").addEventListener("click", () => this.#activarSensores());
    q(panel, "[data-accion=neutral]").addEventListener("click", () => {
      const r = this.#motor.calibrar(this.#lectura);
      this.#registrar(r.mensaje, r.ok ? "ok" : "info");
    });
    const hab = q(panel, "[data-accion=mantener]");
    const presionar = (e) => { e.preventDefault(); if (e.pointerId !== undefined) hab.setPointerCapture?.(e.pointerId); this.#control.presionar(); };
    const soltar = () => this.#desarmar("se soltó la habilitación");
    hab.addEventListener("pointerdown", presionar);
    for (const ev of ["pointerup", "pointercancel", "lostpointercapture"]) hab.addEventListener(ev, soltar);
    hab.addEventListener("contextmenu", (e) => e.preventDefault());
  }

  activar() {}

  desactivar() {
    this.#desarmar("cambio de entrada");
    clearInterval(this.#reloj);
    this.#sensores.desactivar();
    this.#activos = false;
    texto(q(this.#panel, ".gm-estado-entrada"), "Sensores apagados.");
  }

  async #activarSensores() {
    try {
      const permiso = await this.#sensores.solicitarPermisos();   // dentro del clic (iOS)
      this.#sensores.activar();
      this.#activos = true;
      texto(q(this.#panel, ".gm-estado-entrada"), `Sensores activos (permiso: ${permiso}). Captura el neutral.`);
      clearInterval(this.#reloj);
      this.#reloj = setInterval(() => this.#ciclo(performance.now()), 100);   // corta por datos atrasados y termina pulsos
    } catch (e) {
      texto(q(this.#panel, ".gm-estado-entrada"), e.message);
      this.#registrar(`Giroscopio: ${e.message}`, "error");
    }
  }

  #ciclo(ahora) {
    const ok = this.#activos && this.#sensores.frescura(ahora, 500).orientacion;
    const pedido = this.#control.actualizar({ orientacion: this.#propuesta, sacudida: this.#estadoSac, datosOk: ok }, ahora);
    if (pedido) this.#solicitar(pedido.comando);
    texto(q(this.#panel, ".gm-lectura"), `${this.#control.estado} · ${this.#propuesta.tipo}${this.#propuesta.comando ? `: ${this.#propuesta.comando}` : ""}`);
  }

  #desarmar(motivo) {
    const p = this.#control.desarmar(motivo);
    if (p) this.#solicitar(p.comando);
  }
}

// ------------------------------------------------------------------ voz (IA: propone, se confirma)
export class EntradaVoz {
  #panel; #solicitar; #registrar; #catalogo; #auth; #idVehiculo;
  #audio = new GestorAudio(VOZ.AUDIO); #control = new ControladorVoz(); #ia;

  constructor(panel, { solicitar, registrar, catalogo, auth, idVehiculo }) {
    this.#panel = panel;
    this.#solicitar = solicitar;
    this.#registrar = registrar;
    this.#catalogo = catalogo;
    this.#auth = auth;
    this.#idVehiculo = idVehiculo;
    this.#ia = new ClienteIA({ baseUrl: VOZ.VOZ_BASE_URL, sesion: { obtener: () => ({ token: auth.obtener() }) } });
    q(panel, "[data-accion=grabar]").addEventListener("click", () => this.#alternar());
    q(panel, "[data-accion=confirmar]").addEventListener("click", () => this.#confirmar());
    q(panel, "[data-accion=cancelar]").addEventListener("click", () => { this.#control.cancelar(); this.#mostrar(null); });
    setInterval(() => this.#vigencia(), 250);
  }

  activar() { this.#control.armar(); }

  desactivar() {
    if (this.#audio.grabando) this.#audio.cancelar();
    this.#control.desarmar("cambio de entrada");
    this.#mostrar(null);
  }

  async #alternar() {
    if (this.#audio.grabando) { this.#audio.detener(); return; }
    if (!String(this.#auth.obtener() ?? "").startsWith("ses_")) { this.#registrar("La voz requiere una sesión de usuario (no de invitado).", "error"); return; }
    texto(q(this.#panel, "[data-accion=grabar]"), "Terminar grabación");
    try {
      const r = await this.#audio.grabar();
      if (r.picoRms < VOZ.AUDIO.UMBRAL_SILENCIO) { this.#registrar("Voz: silencio, no se envió.", "info"); return; }
      const wav = await aWav(r.blob, VOZ.AUDIO.FRECUENCIA_WAV);
      const p = await this.#ia.interpretar({ blob: wav?.blob ?? r.blob, proveedor: q(this.#panel, "select").value, idVehiculo: this.#idVehiculo });
      const real = this.#catalogo().porNombre(p.comando ?? "");
      if (p.valido && (!real || real.codigo !== p.codigo)) { this.#registrar(`Voz: ${p.comando} no coincide con el catálogo; se rechaza.`, "error"); return; }
      texto(q(this.#panel, ".gm-transcripcion"), p.transcripcion || "(vacía)");
      if (this.#control.recibir(p, performance.now())) this.#mostrar(p);
      else { this.#mostrar(null); this.#registrar(`Voz rechazada: ${p.motivo}`, "info"); }
    } catch (e) {
      if (!e.cancelada) this.#registrar(`Voz: ${e.message}`, "error");
    } finally {
      texto(q(this.#panel, "[data-accion=grabar]"), "Grabar orden");
    }
  }

  #confirmar() {
    const p = this.#control.propuesta;
    if (!p) return;
    const r = this.#control.confirmar(p.id, performance.now());
    if (!r.ok) { this.#registrar(r.motivo, "info"); return; }
    this.#solicitar(r.pedido.comando);       // confirmación explícita
    this.#mostrar(null);
  }

  #vigencia() {
    const p = this.#control.propuesta;
    const vigente = this.#control.vigente(performance.now());
    q(this.#panel, "[data-accion=confirmar]").disabled = !vigente;
    if (p && !vigente) { this.#control.cancelar(); this.#mostrar(null); this.#registrar("La propuesta de voz venció.", "info"); }
  }

  #mostrar(p) {
    texto(q(this.#panel, ".gm-propuesta"), p ? `${p.comando} (código ${p.codigo}) · confirma antes de 15 s` : "—");
  }
}
