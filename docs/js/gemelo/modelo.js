// Modelo 3D por piezas (grupos Three.js) de la YIGONG YG 258C, a escala real (metros), ajustado a las fotos de la unidad.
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
    // Colores tomados de las fotos de la unidad real. Metalicidad baja: sin mapa de entorno, los metales se verían negros.
    amarillo: std(0xd2a03a, 0.45, 0.05),
    blanco: std(0xeeeee8, 0.4, 0.02),
    gris: std(0x8d949c, 0.5, 0.15),
    grisOscuro: std(0x4f565e, 0.6, 0.1),
    franja: std(0x45597a, 0.5, 0.05),
    oruga: std(0x1e2025, 0.85, 0.1),
    goma: std(0x1b1d21, 0.9, 0.05),
    cromo: std(0xb8bec6, 0.3, 0.45),
    acero: std(0x9aa1a9, 0.35, 0.35),
    vidrio: std(0x16212c, 0.1, 0.2),
    rejilla: std(0x3a4048, 0.7, 0.3),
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
  const bastidor = caja(THREE, `${nombre}.bastidor`, mm(recta + 6), mm(alto * 0.6), ancho * 0.96, mat.gris);
  g.add(bastidor);
  // ventanas rectangulares del bastidor (cara exterior), como en la unidad real
  const exterior = Math.sign(z) * (ancho * 0.48 + mm(0.3));
  for (let i = 0; i < 4; i++) {
    const v = caja(THREE, `${nombre}.ventana${i + 1}`, mm(8), mm(alto * 0.26), mm(0.6), mat.grisOscuro);
    v.position.set(mm(-recta / 2 + 14 + (i * (recta - 28)) / 3), 0, exterior);
    v.castShadow = false;
    g.add(v);
  }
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
  const cil = new THREE.Mesh(new THREE.CylinderGeometry(mm(4), mm(4), mm(datos.cilindro), 16), mat.grisOscuro);
  cil.name = `${nombre}.cilindro`; cil.castShadow = true;
  const vas = new THREE.Mesh(new THREE.CylinderGeometry(mm(2.2), mm(2.2), mm(datos.vastago), 12), mat.cromo);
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
  const anchoP = val(P.ancho); const altoP = val(P.alto);
  const anillo = new THREE.Mesh(new THREE.CylinderGeometry(mm(32), mm(32), mm(6), 32), mat.grisOscuro);
  anillo.name = "plataforma.anillo"; anillo.position.y = mm(-3);
  // base gris bajo la carrocería
  const base = caja(THREE, "plataforma.base", mm(P.largo), mm(6), mm(anchoP + 2), mat.gris);
  base.position.set(mm((xAtras + xFrente) / 2), mm(3), 0);
  plataforma.add(anillo, base);
  // carrocería amarilla: bloque trasero completo + gabinete delantero derecho (la cabina va a la izquierda)
  const xCab = val(M.cabina.frente) - val(M.cabina.largo);
  const cuerpo = caja(THREE, "plataforma.motor", mm(xCab - xAtras), mm(altoP), mm(anchoP), mat.amarillo);
  cuerpo.position.set(mm((xAtras + xCab) / 2), mm(6 + altoP / 2), 0);
  const gabinete = caja(THREE, "plataforma.gabinete", mm(38), mm(altoP), mm(22), mat.amarillo);
  gabinete.position.set(mm(xCab + 19), mm(6 + altoP / 2), mm(anchoP / 2 - 11));
  const pie = caja(THREE, "plataforma.pieBrazo", mm(46), mm(altoP * 0.75), mm(20), mat.amarillo);
  pie.position.set(mm(xCab + 23), mm(6 + altoP * 0.375), mm(val(M.brazo.pivote.z)));
  // contrapeso trasero redondeado
  const contrapeso = new THREE.Mesh(new THREE.CylinderGeometry(mm(altoP / 2), mm(altoP / 2), mm(anchoP), 24, 1, false, Math.PI, Math.PI), mat.amarillo);
  contrapeso.name = "plataforma.contrapeso"; contrapeso.castShadow = true;
  contrapeso.rotation.x = Math.PI / 2; contrapeso.scale.set(0.22, 1, 1);
  contrapeso.position.set(mm(xAtras), mm(6 + altoP / 2), 0);
  plataforma.add(cuerpo, gabinete, pie, contrapeso);
  // franja azul y rejilla en ambos costados
  for (const lado of [-1, 1]) {
    const zc = lado * (anchoP / 2 + 0.4);
    const largoFranja = lado < 0 ? xCab - xAtras - 4 : xCab + 38 - xAtras - 4;
    const franja = caja(THREE, `plataforma.franja${lado < 0 ? "Izq" : "Der"}`, mm(largoFranja), mm(3), mm(1), mat.franja);
    franja.position.set(mm(xAtras + 2 + largoFranja / 2), mm(6 + altoP * 0.3), mm(zc));
    const rejilla = caja(THREE, `plataforma.rejilla${lado < 0 ? "Izq" : "Der"}`, mm(16), mm(14), mm(1), mat.rejilla);
    rejilla.position.set(mm(xAtras + 16), mm(6 + altoP * 0.62), mm(zc));
    franja.castShadow = rejilla.castShadow = false;
    plataforma.add(franja, rejilla);
  }
  // pasamanos sobre la carrocería
  for (const zr of [-anchoP / 2 + 4, anchoP / 2 - 4]) {
    const pasamanos = caja(THREE, `plataforma.pasamanos${zr < 0 ? "Izq" : "Der"}`, mm(70), mm(2), mm(2), mat.grisOscuro);
    pasamanos.position.set(mm(xAtras + 50), mm(6 + altoP + 4), mm(zr));
    plataforma.add(pasamanos);
    for (const xp of [xAtras + 16, xAtras + 50, xAtras + 84]) {
      const poste = caja(THREE, "plataforma.poste", mm(2), mm(4), mm(2), mat.grisOscuro);
      poste.position.set(mm(xp), mm(6 + altoP + 2), mm(zr));
      plataforma.add(poste);
    }
  }

  // cabina blanca (izquierda adelante) con rejilla protectora gris arriba
  const C = M.cabina;
  const cabina = new THREE.Group(); cabina.name = "cabina";
  const cl = val(C.largo); const ca = val(C.alto); const cw = val(C.ancho);
  cabina.position.set(mm(val(C.frente) - cl / 2), mm(6 + ca / 2), mm(val(C.lado) + cw / 2));
  const cuerpoCabina = caja(THREE, "cabina.cuerpo", mm(cl), mm(ca), mm(cw), mat.blanco);
  const parabrisas = caja(THREE, "cabina.parabrisas", mm(1.2), mm(ca * 0.45), mm(cw * 0.78), mat.vidrio);
  parabrisas.position.set(mm(cl / 2 + 0.5), mm(ca * 0.12), 0);
  const ventanaLado = caja(THREE, "cabina.ventana", mm(cl * 0.55), mm(ca * 0.42), mm(1.2), mat.vidrio);
  ventanaLado.position.set(mm(cl * 0.12), mm(ca * 0.14), mm(-cw / 2 - 0.5));
  const puerta = caja(THREE, "cabina.puerta", mm(cl * 0.2), mm(ca * 0.42), mm(1.2), mat.vidrio);
  puerta.position.set(mm(-cl * 0.32), mm(ca * 0.14), mm(-cw / 2 - 0.5));
  const protector = caja(THREE, "cabina.protector", mm(cl + 4), mm(2), mm(cw + 2), mat.rejilla);
  protector.position.set(mm(2), mm(ca / 2 + 4), 0);
  cabina.add(cuerpoCabina, parabrisas, ventanaLado, puerta, protector);
  for (let i = 0; i < 4; i++) {
    const barrita = caja(THREE, "cabina.barra", mm(2), mm(4), mm(cw + 2), mat.rejilla);
    barrita.position.set(mm(-cl / 2 + 4 + (i * (cl - 4)) / 3), mm(ca / 2 + 2), 0);
    cabina.add(barrita);
  }
  plataforma.add(cabina);

  // capó gris del motor (atrás, arriba)
  const cub = M.cubierta;
  const cubierta = new THREE.Group(); cubierta.name = "cubierta";
  cubierta.position.set(mm(xAtras + 18), mm(6 + altoP), 0);
  const tapa = caja(THREE, "cubierta.tapa", mm(cub.largo), mm(cub.alto), mm(cub.ancho), mat.grisOscuro);
  tapa.position.set(mm(val(cub.largo) / 2), mm(val(cub.alto) / 2), 0);
  const lineas = caja(THREE, "cubierta.ventilacion", mm(val(cub.largo) * 0.5), mm(0.8), mm(val(cub.ancho) * 0.6), mat.rejilla);
  lineas.position.set(mm(val(cub.largo) * 0.4), mm(val(cub.alto) + 0.4), 0);
  cubierta.add(tapa, lineas);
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
    barra(THREE, "brazoPrincipal.tramoInferior", { x: 0, y: 0 }, enBrazo(F.codo), grosor, anchoB, mat.amarillo),
    barra(THREE, "brazoPrincipal.tramoSuperior", enBrazo(F.codo), enBrazo(F.pasadorAntebrazo), grosor * 0.78, anchoB, mat.amarillo),
    pasador(THREE, "brazoPrincipal.pasador", { x: 0, y: 0 }, anchoB * 1.6, mat.cromo),
  );

  // ---- brazo secundario
  const s = enBrazo(F.pasadorAntebrazo);
  const brazoSecundario = new THREE.Group(); brazoSecundario.name = "brazoSecundario";
  brazoSecundario.position.set(s.x, s.y, 0);
  brazoPrincipal.add(brazoSecundario);
  const enAnte = (p) => enMetros(p, F.pasadorAntebrazo);
  brazoSecundario.add(
    barra(THREE, "brazoSecundario.cuerpo", enAnte(F.anclaAntebrazoVastago), enAnte(F.pasadorCucharon), mm(M.antebrazo.grosor), mm(M.antebrazo.ancho), mat.amarillo),
    pasador(THREE, "brazoSecundario.pasador", { x: 0, y: 0 }, mm(M.antebrazo.ancho) * 1.6, mat.cromo),
  );

  // ---- cucharón (perfil extruido)
  const q = enAnte(F.pasadorCucharon);
  const cucharon = new THREE.Group(); cucharon.name = "cucharon";
  cucharon.position.set(q.x, q.y, 0);
  brazoSecundario.add(cucharon);
  const enCuch = (p) => enMetros(p, F.pasadorCucharon);
  const punta = enCuch(F.puntaCucharon);
  // perfil lateral tomado de las fotos: dorso curvo hacia adelante, boca y dientes hacia la máquina
  const perfil = new THREE.Shape();
  const fondo = val(M.cucharon.alto);
  perfil.moveTo(mm(-6), mm(6));
  perfil.lineTo(mm(14), mm(6));
  perfil.quadraticCurveTo(mm(fondo * 0.8), mm(0), mm(fondo * 0.66), mm(-24));
  perfil.quadraticCurveTo(mm(fondo * 0.45), mm(-46), punta.x + mm(18), punta.y - mm(1));
  perfil.lineTo(punta.x + mm(4), punta.y);
  perfil.lineTo(punta.x + mm(6), punta.y + mm(10));
  perfil.quadraticCurveTo(mm(-4), mm(-20), mm(-6), mm(6));
  const anchoC = mm(M.cucharon.ancho);
  const geoC = new THREE.ExtrudeGeometry(perfil, { depth: anchoC, bevelEnabled: false });
  geoC.translate(0, 0, -anchoC / 2);
  const cuerpoCuch = new THREE.Mesh(geoC, mat.acero);
  cuerpoCuch.name = "cucharon.cuerpo"; cuerpoCuch.castShadow = true;
  cucharon.add(cuerpoCuch, pasador(THREE, "cucharon.pasador", { x: 0, y: 0 }, anchoC * 0.6, mat.cromo));
  const nd = val(M.cucharon.dientes);
  for (let i = 0; i < nd; i++) {
    const d = caja(THREE, `cucharon.diente${i + 1}`, mm(7), mm(2.5), mm(3.5), mat.grisOscuro);
    d.position.set(punta.x + mm(1), punta.y, -anchoC / 2 + ((i + 0.5) * anchoC) / nd);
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
