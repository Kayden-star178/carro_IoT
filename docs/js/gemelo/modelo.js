// Modelo 3D por piezas (grupos Three.js) de la YIGONG YG 258C, a escala real (metros).
// Jerarquía: raiz → chasis → {orugaIzquierda, orugaDerecha, plataforma → {cabina, cubierta,
// brazoPrincipal → brazoSecundario → cucharon, pistones}}. Cada pivote está en su pasador.
// Recibe THREE por parámetro (DIP): se puede construir en el navegador o en Node para pruebas.
import { MEDIDAS, mm } from "./medidas.js";
import { PUNTOS_FOTO, PISTONES, geometriaOruga, posicionEslabon } from "./cinematica.js";

const M = MEDIDAS;
const val = (d) => d.valor;

export function crearMateriales(THREE) {
  const std = (color, rugosidad, metal, extra = {}) => new THREE.MeshStandardMaterial({ color, roughness: rugosidad, metalness: metal, ...extra });
  return {
    // Metalicidad baja: sin mapa de entorno, los metales se verían casi negros.
    naranja: std(0xf2a127, 0.5, 0.05),
    gris: std(0x9aa0a8, 0.5, 0.12),
    grisOscuro: std(0x5a6068, 0.6, 0.1),
    oruga: std(0x2a2d33, 0.85, 0.15),
    goma: std(0x1b1d21, 0.9, 0.05),
    cromo: std(0xe6e9ed, 0.25, 0.5),
    vidrio: std(0x1d3a4f, 0.08, 0.3, { transparent: true, opacity: 0.75 }),
    rejilla: std(0x30343b, 0.7, 0.3),
  };
}

function caja(THREE, nombre, l, a, an, material) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(l, a, an), material);
  m.name = nombre;
  m.castShadow = true;
  m.receiveShadow = true;
  return m;
}

/** Barra prismática entre dos puntos del plano xy (metros), centrada en z = 0. */
function barra(THREE, nombre, a, b, grosor, ancho, material) {
  const dx = b.x - a.x; const dy = b.y - a.y;
  const largo = Math.hypot(dx, dy);
  const m = caja(THREE, nombre, largo + grosor * 0.6, grosor, ancho, material);
  m.position.set((a.x + b.x) / 2, (a.y + b.y) / 2, 0);
  m.rotation.z = Math.atan2(dy, dx);
  return m;
}

function pasador(THREE, nombre, p, ancho, material) {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(mm(4), mm(4), ancho, 16), material);
  m.name = nombre;
  m.rotation.x = Math.PI / 2;
  m.position.set(p.x, p.y, 0);
  m.castShadow = true;
  return m;
}

const enMetros = (p, origen = { x: 0, y: 0 }) => ({ x: mm(p.x - origen.x), y: mm(p.y - origen.y) });

// ------------------------------------------------------------------ orugas
function crearOruga(THREE, nombre, z, mat) {
  const g = new THREE.Group();
  g.name = nombre;
  const { largo, alto, radio, recta } = geometriaOruga();
  const ancho = mm(M.oruga.ancho);
  g.position.set(0, mm(alto / 2 + 1.5), mm(z));   // +1.5 mm: grosor del eslabón sobre el suelo
  // bastidor lateral
  const bastidor = caja(THREE, `${nombre}.bastidor`, mm(recta), mm(alto * 0.55), ancho * 0.7, mat.grisOscuro);
  g.add(bastidor);
  // rueda motriz (atrás), tensora (adelante) y rodillos
  const ruedas = new THREE.Group();
  ruedas.name = `${nombre}.ruedas`;
  const rueda = (n, x, r) => {
    const m = new THREE.Mesh(new THREE.CylinderGeometry(mm(r), mm(r), ancho * 0.8, 20), mat.gris);
    m.name = n; m.rotation.x = Math.PI / 2; m.position.set(mm(x), 0, 0); m.castShadow = true;
    ruedas.add(m);
    return m;
  };
  rueda(`${nombre}.motriz`, -recta / 2, radio - 3);
  rueda(`${nombre}.tensora`, recta / 2, radio - 3);
  const n = val(M.oruga.ruedas);
  for (let i = 0; i < n; i++) {
    const r = rueda(`${nombre}.rodillo${i + 1}`, -recta / 2 + ((i + 1) * recta) / (n + 1), 6);
    r.position.y = mm(-radio + 7);
  }
  g.add(ruedas);
  // eslabones (se reubican con la pose: animación independiente por oruga)
  const eslabones = new THREE.Group();
  eslabones.name = `${nombre}.eslabones`;
  const cantidad = 44;
  const geo = new THREE.BoxGeometry(mm(6.5), mm(3), ancho);
  for (let i = 0; i < cantidad; i++) {
    const e = new THREE.Mesh(geo, mat.oruga);
    e.name = `${nombre}.eslabon${i}`;
    e.castShadow = true;
    e.userData.u0 = i / cantidad;
    eslabones.add(e);
  }
  g.add(eslabones);
  g.userData.largo = largo;
  return g;
}

function ubicarEslabones(oruga, fase) {
  const grupo = oruga.getObjectByName(`${oruga.name}.eslabones`);
  for (const e of grupo.children) {
    const p = posicionEslabon(e.userData.u0 + fase);
    e.position.set(mm(p.x), mm(p.y), 0);
    e.rotation.z = p.angulo;
  }
  const giro = fase * 2 * Math.PI * (geometriaOruga().perimetro / (2 * Math.PI * (geometriaOruga().radio - 3)));
  for (const r of oruga.getObjectByName(`${oruga.name}.ruedas`).children) r.rotation.y = -giro;
}

// ------------------------------------------------------------------ pistones
function crearPiston(THREE, nombre, mat, datos) {
  const g = new THREE.Group();
  g.name = nombre;
  const cil = new THREE.Mesh(new THREE.CylinderGeometry(mm(5), mm(5), mm(datos.cilindro), 16), mat.gris);
  cil.name = `${nombre}.cilindro`; cil.castShadow = true;
  const vas = new THREE.Mesh(new THREE.CylinderGeometry(mm(2.6), mm(2.6), mm(datos.vastago), 12), mat.cromo);
  vas.name = `${nombre}.vastago`; vas.castShadow = true;
  g.add(cil, vas);
  return g;
}

/** Orienta un pistón entre su base (en su grupo) y el ancla del vástago (en otra pieza). */
function actualizarPiston(THREE, piston, base, ancla, datos) {
  const destino = ancla.getWorldPosition(new THREE.Vector3());
  piston.parent.worldToLocal(destino);
  const dir = destino.clone().sub(base);
  const largo = dir.length();
  dir.normalize();
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
  const cil = piston.children[0]; const vas = piston.children[1];
  cil.quaternion.copy(q);
  cil.position.copy(base).addScaledVector(dir, mm(datos.cilindro) / 2);
  vas.quaternion.copy(q);
  vas.position.copy(destino).addScaledVector(dir, -mm(datos.vastago) / 2);
  piston.userData.largoMm = largo * 1000;
}

// ------------------------------------------------------------------ modelo completo
export function construirModelo(THREE) {
  const mat = crearMateriales(THREE);
  const raiz = new THREE.Group(); raiz.name = "raiz";
  const chasis = new THREE.Group(); chasis.name = "chasis";
  raiz.add(chasis);

  const ch = M.chasis;
  const cuerpoChasis = caja(THREE, "chasis.cuerpo", mm(ch.largo), mm(ch.alto), mm(ch.ancho), mat.grisOscuro);
  cuerpoChasis.position.y = mm(val(ch.base) + val(ch.alto) / 2);
  chasis.add(cuerpoChasis);
  const sep = val(M.oruga.separacionCentros);
  const orugaIzquierda = crearOruga(THREE, "orugaIzquierda", -sep / 2, mat);
  const orugaDerecha = crearOruga(THREE, "orugaDerecha", sep / 2, mat);
  chasis.add(orugaIzquierda, orugaDerecha);

  // ---- plataforma (gira sobre y)
  const P = M.plataforma;
  const hGiro = val(P.alturaGiro);
  const plataforma = new THREE.Group(); plataforma.name = "plataforma";
  plataforma.position.y = mm(hGiro);
  chasis.add(plataforma);
  const xAtras = -val(P.voladizoTrasero); const xFrente = val(P.largo) + xAtras;
  const anillo = new THREE.Mesh(new THREE.CylinderGeometry(mm(34), mm(34), mm(6), 32), mat.grisOscuro);
  anillo.name = "plataforma.anillo"; anillo.position.y = mm(-3);
  const base = caja(THREE, "plataforma.base", mm(P.largo), mm(14), mm(P.ancho), mat.gris);
  base.position.set(mm((xAtras + xFrente) / 2), mm(7), 0);
  const motor = caja(THREE, "plataforma.motor", mm(92), mm(val(P.alto) - 14), mm(val(P.ancho) - 4), mat.naranja);
  motor.position.set(mm(xAtras + 46), mm(14 + (val(P.alto) - 14) / 2), 0);
  const contrapeso = new THREE.Mesh(new THREE.CylinderGeometry(mm(48), mm(48), mm(30), 32, 1, false, Math.PI / 2, Math.PI), mat.grisOscuro);
  contrapeso.name = "plataforma.contrapeso"; contrapeso.castShadow = true;
  contrapeso.scale.set(0.35, 1, 1); contrapeso.position.set(mm(xAtras + 48 * 0.35), mm(14 + 15), 0);
  const rejilla = caja(THREE, "plataforma.rejilla", mm(30), mm(18), mm(1.5), mat.rejilla);
  rejilla.position.set(mm(xAtras + 30), mm(14 + 24), mm(-val(P.ancho) / 2 + 0.5));
  plataforma.add(anillo, base, motor, contrapeso, rejilla);

  // cabina (izquierda adelante)
  const C = M.cabina;
  const cabina = new THREE.Group(); cabina.name = "cabina";
  const cl = val(C.largo); const ca = val(C.alto); const cw = val(C.ancho);
  cabina.position.set(mm(val(C.frente) - cl / 2), mm(14 + ca / 2), mm(val(C.lado) + cw / 2));
  const cuerpoCabina = caja(THREE, "cabina.cuerpo", mm(cl), mm(ca), mm(cw), mat.naranja);
  const parabrisas = caja(THREE, "cabina.parabrisas", mm(1.5), mm(ca * 0.55), mm(cw * 0.8), mat.vidrio);
  parabrisas.position.set(mm(cl / 2 + 0.6), mm(ca * 0.12), 0);
  const ventanaLado = caja(THREE, "cabina.ventana", mm(cl * 0.6), mm(ca * 0.5), mm(1.5), mat.vidrio);
  ventanaLado.position.set(mm(cl * 0.08), mm(ca * 0.12), mm(-cw / 2 - 0.6));
  cabina.add(cuerpoCabina, parabrisas, ventanaLado);
  plataforma.add(cabina);

  // cubierta gris levantada (atrás, arriba)
  const cub = M.cubierta;
  const cubierta = new THREE.Group(); cubierta.name = "cubierta";
  cubierta.position.set(mm(xAtras + 18), mm(val(P.alto)), mm(14));
  const tapa = caja(THREE, "cubierta.tapa", mm(cub.largo), mm(2), mm(cub.ancho), mat.gris);
  tapa.position.set(mm(val(cub.largo) / 2), 0, 0);
  cubierta.add(tapa);
  cubierta.rotation.z = (val(cub.inclinacion) * Math.PI) / 180;
  plataforma.add(cubierta);

  // ---- brazo principal (pivote en su pasador)
  const F = PUNTOS_FOTO;
  const B = M.brazo;
  const p0 = { x: F.pivoteBrazo.x, y: F.pivoteBrazo.y - hGiro };
  const brazoPrincipal = new THREE.Group(); brazoPrincipal.name = "brazoPrincipal";
  brazoPrincipal.position.set(mm(p0.x), mm(p0.y), mm(B.pivote.z));
  plataforma.add(brazoPrincipal);
  const enBrazo = (p) => enMetros(p, F.pivoteBrazo);
  const grosor = mm(B.grosor); const anchoB = mm(B.ancho);
  brazoPrincipal.add(
    barra(THREE, "brazoPrincipal.tramoInferior", { x: 0, y: 0 }, enBrazo(F.codo), grosor, anchoB, mat.gris),
    barra(THREE, "brazoPrincipal.tramoSuperior", enBrazo(F.codo), enBrazo(F.pasadorAntebrazo), grosor * 0.85, anchoB, mat.gris),
    pasador(THREE, "brazoPrincipal.pasador", { x: 0, y: 0 }, anchoB * 1.6, mat.cromo),
  );

  // ---- brazo secundario
  const s = enBrazo(F.pasadorAntebrazo);
  const brazoSecundario = new THREE.Group(); brazoSecundario.name = "brazoSecundario";
  brazoSecundario.position.set(s.x, s.y, 0);
  brazoPrincipal.add(brazoSecundario);
  const enAnte = (p) => enMetros(p, F.pasadorAntebrazo);
  brazoSecundario.add(
    barra(THREE, "brazoSecundario.cuerpo", enAnte(F.anclaAntebrazoVastago), enAnte(F.pasadorCucharon), mm(M.antebrazo.grosor), mm(M.antebrazo.ancho), mat.gris),
    pasador(THREE, "brazoSecundario.pasador", { x: 0, y: 0 }, mm(M.antebrazo.ancho) * 1.6, mat.cromo),
  );

  // ---- cucharón (perfil extruido)
  const q = enAnte(F.pasadorCucharon);
  const cucharon = new THREE.Group(); cucharon.name = "cucharon";
  cucharon.position.set(q.x, q.y, 0);
  brazoSecundario.add(cucharon);
  const enCuch = (p) => enMetros(p, F.pasadorCucharon);
  const punta = enCuch(F.puntaCucharon);
  const perfil = new THREE.Shape();
  const alto = mm(M.cucharon.alto);
  perfil.moveTo(mm(6), mm(4));
  perfil.lineTo(mm(-14), mm(-4));
  perfil.quadraticCurveTo(mm(-22), punta.y + alto * 0.35, punta.x - mm(4), punta.y);
  perfil.lineTo(punta.x + mm(8), punta.y + mm(2));
  perfil.quadraticCurveTo(mm(9), punta.y + alto * 0.55, mm(10), mm(-6));
  perfil.lineTo(mm(6), mm(4));
  const anchoC = mm(M.cucharon.ancho);
  const geoC = new THREE.ExtrudeGeometry(perfil, { depth: anchoC, bevelEnabled: false });
  geoC.translate(0, 0, -anchoC / 2);
  const cuerpoCuch = new THREE.Mesh(geoC, mat.gris);
  cuerpoCuch.name = "cucharon.cuerpo"; cuerpoCuch.castShadow = true;
  cucharon.add(cuerpoCuch, pasador(THREE, "cucharon.pasador", { x: 0, y: 0 }, anchoC * 0.6, mat.cromo));
  for (let i = 0; i < 4; i++) {
    const d = caja(THREE, `cucharon.diente${i + 1}`, mm(7), mm(3), mm(5), mat.grisOscuro);
    d.position.set(punta.x - mm(5), punta.y, -anchoC / 2 + ((i + 0.5) * anchoC) / 4);
    cucharon.add(d);
  }

  // ---- pistones (base en una pieza, ancla del vástago en la siguiente)
  const anclas = {};
  const crearAncla = (padre, nombre, p) => { const o = new THREE.Object3D(); o.name = nombre; o.position.set(p.x, p.y, 0); padre.add(o); return o; };
  const pistones = {
    brazo: { grupo: crearPiston(THREE, "pistonBrazo", mat, PISTONES.brazo), padre: plataforma,
      base: new THREE.Vector3(mm(F.anclaBrazoBase.x), mm(F.anclaBrazoBase.y - hGiro), mm(B.pivote.z)),
      ancla: crearAncla(brazoPrincipal, "anclaPistonBrazo", enBrazo(F.anclaBrazoVastago)), datos: PISTONES.brazo },
    antebrazo: { grupo: crearPiston(THREE, "pistonAntebrazo", mat, PISTONES.antebrazo), padre: brazoPrincipal,
      base: (() => { const b = enBrazo(F.anclaAntebrazoBase); return new THREE.Vector3(b.x, b.y, 0); })(),
      ancla: crearAncla(brazoSecundario, "anclaPistonAntebrazo", enAnte(F.anclaAntebrazoVastago)), datos: PISTONES.antebrazo },
    cucharon: { grupo: crearPiston(THREE, "pistonCucharon", mat, PISTONES.cucharon), padre: brazoSecundario,
      base: (() => { const b = enAnte(F.anclaCucharonBase); return new THREE.Vector3(b.x, b.y, mm(10)); })(),
      ancla: crearAncla(cucharon, "anclaPistonCucharon", { ...enCuch(F.anclaCucharonVastago) }), datos: PISTONES.cucharon },
  };
  pistones.cucharon.ancla.position.z = mm(10);
  for (const p of Object.values(pistones)) p.padre.add(p.grupo);
  Object.assign(anclas, pistones);

  const piezas = { raiz, chasis, orugaIzquierda, orugaDerecha, plataforma, cabina, cubierta, brazoPrincipal, brazoSecundario, cucharon };
  return { raiz, piezas, pistones: anclas, materiales: mat };
}

/** Aplica una pose (de cinematica.EstadoGemelo) al modelo. */
export function aplicarPose(THREE, modelo, pose) {
  const { piezas } = modelo;
  const g = Math.PI / 180;
  piezas.raiz.position.set(mm(pose.x), 0, mm(pose.z));
  piezas.raiz.rotation.y = pose.rumbo;
  piezas.plataforma.rotation.y = pose.giroCabina * g;
  piezas.brazoPrincipal.rotation.z = pose.brazoPrincipal * g;
  piezas.brazoSecundario.rotation.z = pose.brazoSecundario * g;
  piezas.cucharon.rotation.z = pose.cucharon * g;
  ubicarEslabones(piezas.orugaIzquierda, pose.orugaIzquierda);
  ubicarEslabones(piezas.orugaDerecha, pose.orugaDerecha);
  piezas.raiz.updateMatrixWorld(true);
  for (const p of Object.values(modelo.pistones)) actualizarPiston(THREE, p.grupo, p.base, p.ancla, p.datos);
}

/** Medidas del modelo (mm) con la caja envolvente en la pose actual. */
export function medirModelo(THREE, modelo) {
  modelo.raiz.updateMatrixWorld(true);
  const caja3 = new THREE.Box3().setFromObject(modelo.raiz);
  const t = caja3.getSize(new THREE.Vector3());
  return { largo: t.x * 1000, alto: t.y * 1000, ancho: t.z * 1000, min: caja3.min.clone().multiplyScalar(1000), max: caja3.max.clone().multiplyScalar(1000) };
}
