// Despachador del gemelo: entradas, modos, eventos WSS y seguridad.
import { test } from "node:test";
import assert from "node:assert/strict";
import { DespachadorGemelo, MODOS, leerCalibracion, guardarCalibracion } from "../docs/js/gemelo/despachador.js";
import { EstadoGemelo } from "../docs/js/gemelo/cinematica.js";

function crear({ detenerOk = true } = {}) {
  const estado = new EstadoGemelo();
  const enviados = []; const detenidos = []; const avisos = [];
  const d = new DespachadorGemelo({
    estado,
    enviarReal: (c, f) => enviados.push([c, f]),
    detenerReal: async (f) => { detenidos.push(f); return detenerOk; },
  });
  d.on("aviso", (a) => avisos.push(a));
  return { d, estado, enviados, detenidos, avisos };
}
const ev = (comando, t, extra = {}) => ({ tipo: "movimiento_individual", id_vehiculo: 2, comando, codigo: 1, marca_temporal: new Date(t).toISOString(), datos: {}, ...extra });
const listo = (d) => d.setContexto({ wss: true, sesion: true, calibrado: true });

test("inicia en DEMO, joystick activo, REAL desarmado", () => {
  const { d } = crear();
  assert.equal(d.modo, MODOS.DEMO); assert.equal(d.entrada, "joystick"); assert.equal(d.habilitado, false);
});

test("DEMO anima localmente y nunca escribe en la API", () => {
  const { d, estado, enviados, detenidos } = crear();
  assert.equal(d.solicitar("ADELANTE", "joystick").ok, true);
  assert.equal(estado.activo, "ADELANTE");
  assert.equal(d.ultimo.etapa, "simulado (DEMO)");
  d.solicitar("DETENER", "joystick");
  assert.equal(estado.activo, null);
  assert.deepEqual(enviados, []); assert.deepEqual(detenidos, []);
});

test("solo la entrada activa puede pedir; cambiar de entrada pide STOP", () => {
  const { d, estado } = crear();
  assert.equal(d.solicitar("ADELANTE", "voz").ok, false);
  d.solicitar("ADELANTE", "joystick");
  d.cambiarEntrada("voz");
  assert.equal(estado.activo, null);
  assert.equal(d.ultimo.comando, "DETENER");
  assert.equal(d.solicitar("ATRAS", "joystick").ok, false);
  assert.equal(d.solicitar("ATRAS", "voz").ok, true);
});

test("REAL desarmado: espejo de eventos, no envía", () => {
  const { d, estado, enviados } = crear();
  listo(d);
  d.setModo(MODOS.REAL);
  assert.equal(d.solicitar("ADELANTE", "joystick").ok, false);
  assert.deepEqual(enviados, []);
  assert.equal(d.alEvento(ev("ADELANTE", 1000)), "animado");
  assert.equal(estado.activo, "ADELANTE");
  assert.equal(d.poseEstimada, true);
});

test("habilitar exige REAL, calibración, sesión y WSS", () => {
  const { d } = crear();
  assert.match(d.habilitar(true).motivo, /modo REAL/);
  d.setModo(MODOS.REAL);
  d.setContexto({ wss: true, sesion: true, calibrado: false });
  assert.match(d.habilitar(true).motivo, /calibrado/);
  d.setContexto({ calibrado: true });
  assert.equal(d.habilitar(true).ok, true);
});

test("REAL habilitado: envía, HTTP aceptado NO anima; el evento sí", () => {
  const { d, estado, enviados } = crear();
  listo(d); d.setModo(MODOS.REAL); d.habilitar(true);
  d.solicitar("SUBIR_BRAZO", "joystick");
  assert.deepEqual(enviados, [["SUBIR_BRAZO", "joystick"]]);
  d.alResultadoHttp({ comando: "SUBIR_BRAZO", aceptado: true });
  assert.equal(d.ultimo.etapa, "aceptado por la API (HTTP)");
  assert.equal(estado.activo, null, "aceptar no es ejecutar");
  d.alEvento(ev("SUBIR_BRAZO", 2000, { codigo: 7 }));
  assert.equal(estado.activo, "SUBIR_BRAZO");
});

test("eventos duplicados y obsoletos se ignoran; tipos ajenos también", () => {
  const { d } = crear();
  d.setModo(MODOS.REAL);
  assert.equal(d.alEvento(ev("ADELANTE", 5000)), "animado");
  assert.equal(d.alEvento(ev("ADELANTE", 5000)), "duplicado");
  assert.equal(d.alEvento(ev("ATRAS", 4000, { codigo: 2 })), "obsoleto");
  assert.equal(d.alEvento({ tipo: "pong" }), "ignorado");
  assert.equal(d.alEvento({ tipo: "estado_actual", comando: "ADELANTE" }), "ignorado");
});

test("DEMO no anima con eventos WSS", () => {
  const { d, estado } = crear();
  assert.equal(d.alEvento(ev("ADELANTE", 1000)), "solo DEMO");
  assert.equal(estado.activo, null);
});

test("evento detener / fin de DEMO detiene; demo_movimiento usa su duración", () => {
  const { d, estado } = crear();
  d.setModo(MODOS.REAL);
  d.alEvento({ tipo: "demo_movimiento", comando: "GIRAR_CABINA_IZQUIERDA", codigo: 13, marca_temporal: new Date(1000).toISOString(), datos: { duracion_ms: 2500 } });
  assert.equal(estado.restanteS, 2.5);
  d.alEvento({ tipo: "detener", comando: null, codigo: null, marca_temporal: new Date(2000).toISOString(), datos: {} });
  assert.equal(estado.activo, null);
});

test("pérdida del WSS: desarma, parada visual y STOP solicitado", async () => {
  const { d, estado, detenidos, avisos } = crear();
  listo(d); d.setModo(MODOS.REAL); d.habilitar(true);
  d.alEvento(ev("ADELANTE", 1000));
  d.setContexto({ wss: false });
  assert.equal(d.habilitado, false);
  assert.equal(estado.activo, null);
  await new Promise((r) => setTimeout(r, 5));
  assert.ok(detenidos.includes("pérdida de WSS"));
  assert.ok(avisos.some((a) => /sin WSS no hay confirmación/.test(a.texto)));
});

test("STOP sin conectividad avisa que no se confirmó", async () => {
  const { d, avisos } = crear({ detenerOk: false });
  listo(d); d.setModo(MODOS.REAL);
  await d.detener("botón");
  assert.ok(avisos.some((a) => /No se pudo confirmar el DETENER/.test(a.texto)));
});

test("cambiar de modo detiene y desarma; al volver no hay replay", () => {
  const { d, estado, enviados } = crear();
  listo(d); d.setModo(MODOS.REAL); d.habilitar(true);
  d.solicitar("ADELANTE", "joystick");
  d.setModo(MODOS.DEMO); d.setModo(MODOS.REAL);
  assert.equal(d.habilitado, false);
  assert.equal(estado.activo, null);
  assert.equal(enviados.length, 1);
});

test("calibración: solo se acepta completa y razonable", () => {
  const mem = new Map(); const almacen = { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, v) };
  assert.equal(leerCalibracion(almacen), null);
  assert.equal(guardarCalibracion({ avance: 40, giro: 0, cabina: 25, brazo: 15 }, almacen), null);
  const c = guardarCalibracion({ avance: "42", giro: 38, cabina: 25, brazo: 15 }, almacen);
  assert.equal(c.avance, 42);
  assert.equal(leerCalibracion(almacen).giro, 38);
});
