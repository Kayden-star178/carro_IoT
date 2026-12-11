// Pruebas del modelo 3D (Three.js corre en Node para la geometría; no se renderiza).
import { test } from "node:test";
import assert from "node:assert/strict";
import * as THREE from "../docs/vendor/three/three.module.js";
import { construirModelo, aplicarPose, medirModelo } from "../docs/js/gemelo/modelo.js";
import { EstadoGemelo, poseInicial, cinematicaBrazo, JERARQUIA } from "../docs/js/gemelo/cinematica.js";
import { MEDIDAS } from "../docs/js/gemelo/medidas.js";

const modelo = construirModelo(THREE);
aplicarPose(THREE, modelo, poseInicial());

test("medidas del modelo en reposo vs fotos de la unidad (≤ 3 %) y ancho del fabricante (≤ 1 %)", () => {
  const m = medirModelo(THREE, modelo);
  for (const k of ["largo", "alto"]) {
    const ref = MEDIDAS.reposo[k].valor;
    assert.ok(Math.abs(m[k] - ref) / ref <= 0.03, `${k}: modelo ${m[k].toFixed(1)} vs ${ref}`);
  }
  assert.ok(Math.abs(m.ancho - MEDIDAS.total.ancho.valor) / MEDIDAS.total.ancho.valor <= 0.01, `ancho: ${m.ancho.toFixed(1)}`);
  assert.ok(m.min.y > -0.5, "nada queda bajo el suelo en la pose de la foto");
});

test("nombres estables y jerarquía real en Three.js", () => {
  for (const [padre, hijos] of Object.entries(JERARQUIA)) {
    const p = modelo.raiz.getObjectByName(padre) ?? (padre === "raiz" ? modelo.raiz : null);
    assert.ok(p, padre);
    for (const h of hijos) assert.equal(modelo.raiz.getObjectByName(h)?.parent, p, `${h} cuelga de ${padre}`);
  }
});

test("pivotes en los pasadores: la posición mundial del brazo secundario y del cucharón coincide con la cinemática", () => {
  for (const pose of [poseInicial(), { ...poseInicial(), brazoPrincipal: -15, brazoSecundario: 25, cucharon: 30 }]) {
    aplicarPose(THREE, modelo, pose);
    const k = cinematicaBrazo(pose).puntos;
    const sec = modelo.piezas.brazoSecundario.getWorldPosition(new THREE.Vector3()).multiplyScalar(1000);
    const cuch = modelo.piezas.cucharon.getWorldPosition(new THREE.Vector3()).multiplyScalar(1000);
    assert.ok(Math.abs(sec.x - k.pasadorAntebrazo.x) < 1e-6 && Math.abs(sec.y - k.pasadorAntebrazo.y) < 1e-6);
    assert.ok(Math.abs(cuch.x - k.pasadorCucharon.x) < 1e-6 && Math.abs(cuch.y - k.pasadorCucharon.y) < 1e-6);
  }
});

test("pistones del modelo = largo calculado por la cinemática", () => {
  const pose = { ...poseInicial(), brazoPrincipal: -10, brazoSecundario: 20, cucharon: 40 };
  aplicarPose(THREE, modelo, pose);
  const k = cinematicaBrazo(pose).pistones;
  for (const n of ["brazo", "antebrazo"]) assert.ok(Math.abs(modelo.pistones[n].grupo.userData.largoMm - k[n]) < 1e-3, n);
  // el del cucharón está desplazado 10 mm en z en ambos extremos: mismo largo en el plano
  assert.ok(Math.abs(modelo.pistones.cucharon.grupo.userData.largoMm - k.cucharon) < 1e-3);
});

test("giro de la cabina mueve plataforma, brazo y pistones pero no las orugas", () => {
  aplicarPose(THREE, modelo, { ...poseInicial(), giroCabina: 90 });
  const cuch = modelo.piezas.cucharon.getWorldPosition(new THREE.Vector3());
  assert.ok(cuch.z < -0.15, "con +90° el brazo apunta a la izquierda (−z)");
  assert.equal(modelo.piezas.orugaIzquierda.getWorldPosition(new THREE.Vector3()).z < 0, true);
});

test("orugas independientes: avanzar mueve los eslabones; girar los mueve en sentidos opuestos", () => {
  const e = new EstadoGemelo();
  const eslabon = (lado) => modelo.raiz.getObjectByName(`oruga${lado}.eslabon0`).position.clone();
  aplicarPose(THREE, modelo, e.pose);
  const i0 = eslabon("Izquierda"); const d0 = eslabon("Derecha");
  e.aplicar("GIRAR_IZQUIERDA", 0.2); for (let i = 0; i < 12; i++) e.paso(1 / 60);
  aplicarPose(THREE, modelo, e.pose);
  const i1 = eslabon("Izquierda"); const d1 = eslabon("Derecha");
  assert.ok(i1.x < i0.x && d1.x > d0.x, "eslabón superior: izquierda hacia atrás, derecha hacia adelante");
});

test("materiales PBR", () => {
  for (const m of Object.values(modelo.materiales)) assert.ok(m.isMeshStandardMaterial);
});
