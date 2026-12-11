// Pruebas de la cinemática del gemelo digital (pura, sin navegador). Ejecutar: node --test "tests_web/**/*.test.mjs"
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  ARTICULACIONES, PISTONES, PUNTOS_FOTO, JERARQUIA, VELOCIDADES, DELTA_MAX_S,
  cinematicaBrazo, poseValida, limitar, normalizarGrados, geometriaOruga, posicionEslabon, EstadoGemelo, poseInicial, distancia,
} from "../docs/js/gemelo/cinematica.js";
import { MEDIDAS, tablaMedidas } from "../docs/js/gemelo/medidas.js";

const cerca = (a, b, tol = 1e-6) => Math.abs(a - b) <= tol;

test("las medidas del fabricante están registradas como tales", () => {
  assert.equal(MEDIDAS.total.largo.valor, 290);
  assert.equal(MEDIDAS.total.alto.valor, 275);
  assert.equal(MEDIDAS.total.ancho.valor, 105);
  assert.equal(MEDIDAS.oruga.largo.valor, 160);
  for (const f of tablaMedidas()) assert.ok(["fabricante", "estimada", "supuesto"].includes(f.fuente), f.medida);
});

test("jerarquía raíz → chasis → plataforma → brazo principal → secundario → cucharón", () => {
  assert.deepEqual(JERARQUIA.raiz, ["chasis"]);
  assert.ok(JERARQUIA.chasis.includes("plataforma"));
  assert.ok(JERARQUIA.plataforma.includes("brazoPrincipal"));
  assert.ok(JERARQUIA.brazoPrincipal.includes("brazoSecundario"));
  assert.ok(JERARQUIA.brazoSecundario.includes("cucharon"));
});

test("pose 0 = pose de la foto: los puntos coinciden", () => {
  const { puntos } = cinematicaBrazo();
  for (const k of ["pivoteBrazo", "codo", "pasadorAntebrazo", "pasadorCucharon", "puntaCucharon"]) {
    assert.ok(cerca(puntos[k].x, PUNTOS_FOTO[k].x) && cerca(puntos[k].y, PUNTOS_FOTO[k].y), k);
  }
});

test("los eslabones del brazo son rígidos: las distancias entre pasadores no cambian", () => {
  const ref = cinematicaBrazo().puntos;
  const L = (p) => [distancia(p.pivoteBrazo, p.codo), distancia(p.pivoteBrazo, p.pasadorAntebrazo),
    distancia(p.pasadorAntebrazo, p.pasadorCucharon), distancia(p.pasadorCucharon, p.puntaCucharon)];
  const base = L(ref);
  for (const pose of [{ brazoPrincipal: -20 }, { brazoSecundario: 30 }, { cucharon: 60 }, { brazoPrincipal: 8, brazoSecundario: -30, cucharon: -40 }]) {
    L(cinematicaBrazo(pose).puntos).forEach((d, i) => assert.ok(cerca(d, base[i], 1e-9), `${JSON.stringify(pose)} eslabón ${i}`));
  }
});

test("signos: + sube el brazo, extiende el antebrazo y abre el cucharón", () => {
  const ref = cinematicaBrazo().puntos;
  assert.ok(cinematicaBrazo({ brazoPrincipal: 5 }).puntos.pasadorAntebrazo.y > ref.pasadorAntebrazo.y);
  assert.ok(cinematicaBrazo({ brazoSecundario: 10 }).puntos.pasadorCucharon.x > ref.pasadorCucharon.x);
  assert.ok(cinematicaBrazo({ cucharon: 10 }).puntos.puntaCucharon.x > ref.puntaCucharon.x);
});

test("límites de articulación", () => {
  assert.equal(limitar("brazoPrincipal", 99), ARTICULACIONES.brazoPrincipal.max);
  assert.equal(limitar("cucharon", -99), ARTICULACIONES.cucharon.min);
  assert.equal(limitar("giroCabina", 720), 720);
  assert.equal(normalizarGrados(190), -170);
  assert.equal(normalizarGrados(-180), 180);
});

test("pistones: dentro de su carrera en todo el rango de cada articulación", () => {
  const art = { brazo: "brazoPrincipal", antebrazo: "brazoSecundario", cucharon: "cucharon" };
  for (const [p, a] of Object.entries(art)) {
    const { min, max } = ARTICULACIONES[a];
    const { cilindro, vastago } = PISTONES[p];
    for (let g = min; g <= max; g += 1) {
      const largo = cinematicaBrazo({ [a]: g }).pistones[p];
      assert.ok(largo >= PISTONES[p].min - 1e-6 && largo <= PISTONES[p].max + 1e-6, `${p} ${g}°`);
      assert.ok(largo <= cilindro + vastago, `${p} ${g}°: el vástago no se sale del cilindro`);
      assert.ok(largo >= cilindro, `${p} ${g}°: el cilindro no atraviesa el anclaje`);
    }
  }
});

test("interpenetración: suelo y plataforma", () => {
  assert.equal(poseValida({}).ok, true);
  assert.match(poseValida({ brazoPrincipal: ARTICULACIONES.brazoPrincipal.min }).motivo, /suelo/);
  // con la geometría real (brazo largo) el cucharón no alcanza la plataforma dentro de los límites…
  assert.equal(poseValida({ brazoSecundario: ARTICULACIONES.brazoSecundario.min, cucharon: ARTICULACIONES.cucharon.min }).ok, true);
  // …pero el detector la protege si se fuerza una pose fuera de límites
  assert.match(poseValida({ brazoSecundario: -100, cucharon: -50 }).motivo, /plataforma/);
});

test("oruga: el recorrido de eslabones es continuo y cerrado", () => {
  const { radio, recta, perimetro } = geometriaOruga();
  assert.ok(cerca(perimetro, 2 * recta + 2 * Math.PI * radio));
  let anterior = posicionEslabon(0);
  const pasos = 2000;
  for (let i = 1; i <= pasos; i++) {
    const p = posicionEslabon(i / pasos);
    assert.ok(distancia(p, anterior) <= (perimetro / pasos) * 1.001 + 1e-9, `salto en u=${i / pasos}`);
    anterior = p;
  }
  assert.ok(distancia(posicionEslabon(0), posicionEslabon(1)) < 1e-9);
  assert.ok(cerca(posicionEslabon(0.25).y ** 2 + 0, posicionEslabon(0.25).y ** 2));
});

test("ADELANTE 1 s: avanza la velocidad supuesta, sin girar, orugas iguales", () => {
  const e = new EstadoGemelo();
  e.aplicar("ADELANTE", 1);
  for (let i = 0; i < 100; i++) e.paso(1 / 60);
  assert.ok(cerca(e.pose.x, VELOCIDADES.avance, 1e-6));
  assert.ok(cerca(e.pose.z, 0) && cerca(e.pose.rumbo, 0));
  assert.ok(cerca(e.pose.orugaIzquierda, e.pose.orugaDerecha));
  assert.equal(e.activo, null, "el movimiento termina a su duración");
});

test("la duración se respeta exactamente sin importar el tamaño de los pasos (sin deriva)", () => {
  for (const dt of [1 / 30, 1 / 60, 1 / 144, 0.2, 0.013]) {
    const e = new EstadoGemelo();
    e.aplicar("SUBIR_BRAZO", 0.5);
    for (let t = 0; t < 2; t += dt) e.paso(dt);
    assert.ok(cerca(e.pose.brazoPrincipal, VELOCIDADES.brazo * 0.5, 1e-9), `dt=${dt}: ${e.pose.brazoPrincipal}`);
  }
});

test("delta acotado: un salto grande no teletransporta", () => {
  const e = new EstadoGemelo();
  e.aplicar("ADELANTE", 1);
  e.paso(10);
  assert.ok(cerca(e.pose.x, VELOCIDADES.avance * DELTA_MAX_S, 1e-9));
});

test("giro diferencial: orugas en sentido contrario, gira sobre su eje", () => {
  const e = new EstadoGemelo();
  e.aplicar("GIRAR_IZQUIERDA", 1);
  for (let i = 0; i < 60; i++) e.paso(1 / 60);
  assert.ok(cerca((e.pose.rumbo * 180) / Math.PI, VELOCIDADES.giro, 1e-6));
  assert.ok(cerca(e.pose.x, 0, 1e-9) && cerca(e.pose.z, 0, 1e-9));
  assert.ok(e.pose.orugaIzquierda > 0.5 && e.pose.orugaDerecha < 0.5, "izquierda hacia atrás, derecha hacia adelante");
});

test("rumbo: tras 8 giros de 45° vuelve exactamente al inicio (sin deriva)", () => {
  const e = new EstadoGemelo();
  for (let k = 0; k < 8; k++) { e.aplicar("GIRAR_DERECHA", 1); for (let i = 0; i < 61; i++) e.paso(1 / 60); }
  assert.ok(Math.abs(e.pose.rumbo) < 1e-9);
});

test("cabina gira y se normaliza", () => {
  const e = new EstadoGemelo();
  e.pose.giroCabina = 170;
  e.aplicar("GIRAR_CABINA_IZQUIERDA", 1);
  for (let i = 0; i < 60; i++) e.paso(1 / 60);
  assert.ok(cerca(e.pose.giroCabina, -160, 1e-6));
});

test("DETENER corta de inmediato; un comando nuevo reemplaza al anterior", () => {
  const e = new EstadoGemelo();
  e.aplicar("ADELANTE", 1); e.paso(0.02); e.aplicar("DETENER", 0);
  const x = e.pose.x; e.paso(0.05);
  assert.equal(e.pose.x, x);
  e.aplicar("ADELANTE", 1); e.paso(0.02); e.aplicar("ATRAS", 1); e.paso(0.02);
  assert.ok(cerca(e.pose.x, x, 1e-9));
});

test("tope con el suelo: BAJAR_BRAZO se detiene antes de atravesarlo", () => {
  const e = new EstadoGemelo();
  e.aplicar("BAJAR_BRAZO", 5);
  for (let i = 0; i < 400; i++) e.paso(1 / 60);
  assert.equal(poseValida(e.pose).ok, true);
  assert.match(e.ultimoTope, /suelo/);
  assert.equal(e.activo, null);
});

test("comandos desconocidos o sin duración no animan", () => {
  const e = new EstadoGemelo();
  assert.equal(e.aplicar("LUZ", 1), false);
  assert.equal(e.aplicar("ADELANTE", 0), false);
  assert.equal(e.aplicar("BORRAR", 1), false);
  assert.deepEqual(e.pose, poseInicial());
});
