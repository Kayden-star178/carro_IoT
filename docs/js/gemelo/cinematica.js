// Cinemática PURA del gemelo (sin Three.js ni DOM): articulaciones, límites, pistones entre anclajes,
// orugas y desplazamiento diferencial. La usan el modelo 3D y las pruebas unitarias.
// Ángulos en radianes salvo donde se indique. Distancias en milímetros (plano del brazo: x adelante, y arriba).
import { MEDIDAS } from "./medidas.js";

const v = (d) => d.valor;
const rad = (g) => (g * Math.PI) / 180;

// ------------------------------------------------------------------ jerarquía y articulaciones
/** Jerarquía de nodos (nombres estables, usados también como `name` en Three.js). */
export const JERARQUIA = Object.freeze({
  raiz: ["chasis"],
  chasis: ["orugaIzquierda", "orugaDerecha", "plataforma"],
  plataforma: ["cabina", "cubierta", "brazoPrincipal", "pistonBrazo"],
  brazoPrincipal: ["brazoSecundario", "pistonAntebrazo"],
  brazoSecundario: ["cucharon", "pistonCucharon"],
});

/**
 * Articulaciones: eje local, límites (grados, relativos a la pose de la foto = 0) y signo.
 * Límites y velocidades son SUPUESTOS hasta medir el vehículo real.
 */
export const ARTICULACIONES = Object.freeze({
  giroCabina: Object.freeze({ nodo: "plataforma", eje: "y", min: -Infinity, max: Infinity, signo: "+ = cabina a la izquierda (vista desde arriba)", fuente: "supuesto" }),
  brazoPrincipal: Object.freeze({ nodo: "brazoPrincipal", eje: "z", min: -55, max: 10, signo: "+ = sube", fuente: "supuesto" }),
  brazoSecundario: Object.freeze({ nodo: "brazoSecundario", eje: "z", min: -60, max: 45, signo: "+ = se extiende hacia adelante", fuente: "supuesto" }),
  cucharon: Object.freeze({ nodo: "cucharon", eje: "z", min: -50, max: 70, signo: "+ = abre (punta hacia adelante)", fuente: "supuesto" }),
});

export function limitar(nombre, grados) {
  const a = ARTICULACIONES[nombre];
  return Math.min(a.max, Math.max(a.min, grados));
}

/** Normaliza un ángulo en grados a (−180, 180]. */
export function normalizarGrados(g) {
  let x = ((g % 360) + 360) % 360;
  if (x > 180) x -= 360;
  return x;
}

// ------------------------------------------------------------------ cadena del brazo (2D)
const P0 = { x: v(MEDIDAS.brazo.pivote.x), y: v(MEDIDAS.brazo.pivote.y) };
const K = { x: v(MEDIDAS.brazo.codo.x), y: v(MEDIDAS.brazo.codo.y) };
const S = { x: v(MEDIDAS.brazo.pasadorAntebrazo.x), y: v(MEDIDAS.brazo.pasadorAntebrazo.y) };
const Q = { x: v(MEDIDAS.antebrazo.pasadorCucharon.x), y: v(MEDIDAS.antebrazo.pasadorCucharon.y) };

/** Puntos de la pose de la foto (mm, marco de la plataforma). Anclajes de pistones: estimados. */
export const PUNTOS_FOTO = Object.freeze({
  pivoteBrazo: P0, codo: K, pasadorAntebrazo: S, pasadorCucharon: Q,
  puntaCucharon: { x: Q.x - 13, y: Q.y - 43 },
  // pistón del brazo: casi vertical, del frente bajo de la plataforma a la cara frontal del brazo
  anclaBrazoBase: { x: 50, y: 66 }, anclaBrazoVastago: { x: 38, y: 132 },
  // pistón del antebrazo: sobre el brazo, del codo a la prolongación superior del antebrazo
  anclaAntebrazoBase: { x: 40, y: 222 }, anclaAntebrazoVastago: { x: S.x - 12, y: S.y + v(MEDIDAS.antebrazo.extensionSuperior) },
  // pistón del cucharón (simplificado, sin biela): base cerca del pasador del antebrazo → oreja del cucharón
  anclaCucharonBase: { x: S.x + 10, y: S.y + 2 }, anclaCucharonVastago: { x: Q.x + 14, y: Q.y + 6 },
});

const sub = (a, b) => ({ x: a.x - b.x, y: a.y - b.y });
const add = (a, b) => ({ x: a.x + b.x, y: a.y + b.y });
function rotar(p, centro, ang) {
  const d = sub(p, centro);
  const c = Math.cos(ang); const s = Math.sin(ang);
  return add(centro, { x: d.x * c - d.y * s, y: d.x * s + d.y * c });
}
export const distancia = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

/**
 * Cinemática directa del brazo en su plano. Ángulos en grados (0 = pose de la foto).
 * Todas giran alrededor de z local; "+" es antihorario visto desde la derecha (sube / se extiende / abre).
 */
export function cinematicaBrazo({ brazoPrincipal = 0, brazoSecundario = 0, cucharon = 0 } = {}) {
  const ab = rad(brazoPrincipal);
  const as = ab + rad(brazoSecundario);          // acumulado
  const ac = as + rad(cucharon);
  const F = PUNTOS_FOTO;
  const enBrazo = (p) => rotar(p, P0, ab);
  const s = enBrazo(S);
  const enAntebrazo = (p) => rotar(enBrazo(p), s, rad(brazoSecundario));
  const q = enAntebrazo(Q);
  const enCucharon = (p) => rotar(enAntebrazo(p), q, rad(cucharon));
  const puntos = {
    pivoteBrazo: P0, codo: enBrazo(K), pasadorAntebrazo: s, pasadorCucharon: q, puntaCucharon: enCucharon(F.puntaCucharon),
    anclaBrazoBase: F.anclaBrazoBase, anclaBrazoVastago: enBrazo(F.anclaBrazoVastago),
    anclaAntebrazoBase: enBrazo(F.anclaAntebrazoBase), anclaAntebrazoVastago: enAntebrazo(F.anclaAntebrazoVastago),
    anclaCucharonBase: enAntebrazo(F.anclaCucharonBase), anclaCucharonVastago: enCucharon(F.anclaCucharonVastago),
  };
  return {
    puntos,
    angulos: { ab, as, ac },
    pistones: {
      brazo: distancia(puntos.anclaBrazoBase, puntos.anclaBrazoVastago),
      antebrazo: distancia(puntos.anclaAntebrazoBase, puntos.anclaAntebrazoVastago),
      cucharon: distancia(puntos.anclaCucharonBase, puntos.anclaCucharonVastago),
    },
  };
}

/** Largo de cada pistón en la pose de la foto y su carrera supuesta (retraído/extendido). */
export const PISTONES = (() => {
  const base = cinematicaBrazo().pistones;
  const r = {};
  for (const [k, largo] of Object.entries(base)) {
    // Rango derivado de los límites de la articulación (para que nunca se "separe" el pistón).
    r[k] = { foto: largo };
  }
  const muestras = { brazo: "brazoPrincipal", antebrazo: "brazoSecundario", cucharon: "cucharon" };
  for (const [k, art] of Object.entries(muestras)) {
    const a = ARTICULACIONES[art];
    // El largo no es monótono con el ángulo: se recorre todo el rango.
    let lo = Infinity; let hi = -Infinity;
    for (let g = a.min; g <= a.max + 1e-9; g += 0.25) {
      const l = cinematicaBrazo({ [art]: g }).pistones[k];
      lo = Math.min(lo, l); hi = Math.max(hi, l);
    }
    r[k].min = lo;
    r[k].max = hi;
    // cilindro + vástago: el cilindro mide el largo mínimo menos un margen; el vástago cubre la carrera
    r[k].cilindro = r[k].min * 0.62;
    r[k].vastago = r[k].max - r[k].cilindro + 2;
  }
  return Object.freeze(r);
})();

/** Zona de la plataforma y la cabina (plano del brazo) que el cucharón no debe invadir. */
export const ZONA_CUERPO = Object.freeze({
  xMax: v(MEDIDAS.plataforma.largo) - v(MEDIDAS.plataforma.voladizoTrasero) + 8,
  yMax: v(MEDIDAS.plataforma.alturaGiro) + v(MEDIDAS.plataforma.alto) + v(MEDIDAS.cabina.alto) + 6,
});

/**
 * ¿La pose evita interpenetraciones? Suelo (y ≥ 0) y cuerpo de la plataforma/cabina.
 * Se revisan la punta y el pasador del cucharón (las partes más bajas y adelantadas del brazo).
 */
export function poseValida(angulos) {
  const { puntos } = cinematicaBrazo(angulos);
  for (const n of ["puntaCucharon", "pasadorCucharon"]) {
    const p = puntos[n];
    if (p.y < 0) return { ok: false, motivo: `${n} tocaría el suelo` };
    if (p.x < ZONA_CUERPO.xMax && p.y < ZONA_CUERPO.yMax) return { ok: false, motivo: `${n} chocaría con la plataforma` };
  }
  return { ok: true, motivo: "" };
}

// ------------------------------------------------------------------ orugas
/** Geometría de una oruga (estadio): dos rectas + dos semicírculos. */
export function geometriaOruga() {
  const largo = v(MEDIDAS.oruga.largo);
  const alto = v(MEDIDAS.oruga.alto);
  const radio = alto / 2;
  const recta = largo - alto;
  return { largo, alto, radio, recta, perimetro: 2 * recta + 2 * Math.PI * radio };
}

/**
 * Posición de un eslabón a lo largo de la oruga. u ∈ [0, 1) recorre el perímetro empezando arriba
 * atrás y avanzando hacia adelante por arriba (sentido de avance del vehículo para la cara inferior).
 * Devuelve {x, y, angulo} en mm, relativos al centro de la oruga.
 */
export function posicionEslabon(u) {
  const { radio, recta, perimetro } = geometriaOruga();
  let s = (((u % 1) + 1) % 1) * perimetro;
  const media = recta / 2;
  if (s < recta) return { x: -media + s, y: radio, angulo: 0 };
  s -= recta;
  const arco = Math.PI * radio;
  if (s < arco) { const t = s / radio; return { x: media + radio * Math.sin(t), y: radio * Math.cos(t), angulo: -t }; }
  s -= arco;
  if (s < recta) return { x: media - s, y: -radio, angulo: -Math.PI };
  s -= recta;
  const t = s / radio;
  return { x: -media - radio * Math.sin(t), y: -radio * Math.cos(t), angulo: -Math.PI - t };
}

// ------------------------------------------------------------------ estado y movimiento
/**
 * Velocidades por comando (por segundo). SUPUESTAS hasta calibrar con el vehículo real
 * (el firmware mantiene cada movimiento individual 1000 ms y luego apaga).
 */
export const VELOCIDADES = Object.freeze({
  avance: 50,          // mm/s, ADELANTE / ATRAS
  giro: 45,            // °/s, GIRAR_IZQUIERDA / DERECHA (orugas en sentido contrario)
  cabina: 30,          // °/s
  brazo: 20,           // °/s
  fuente: "supuesto",
});

/** Comando del catálogo → efecto sobre el estado. Configurable: qué articula SUBIR/BAJAR_BRAZO. */
export const EFECTOS = Object.freeze({
  ADELANTE: { avance: +1 },
  ATRAS: { avance: -1 },
  GIRAR_IZQUIERDA: { giro: +1 },
  GIRAR_DERECHA: { giro: -1 },
  GIRAR_CABINA_IZQUIERDA: { cabina: +1 },
  GIRAR_CABINA_DERECHA: { cabina: -1 },
  SUBIR_BRAZO: { brazoPrincipal: +1 },
  BAJAR_BRAZO: { brazoPrincipal: -1 },
});

export const DELTA_MAX_S = 0.05;           // delta acotado para requestAnimationFrame

export function poseInicial() {
  return { x: 0, z: 0, rumbo: 0, giroCabina: 0, brazoPrincipal: 0, brazoSecundario: 0, cucharon: 0, orugaIzquierda: 0, orugaDerecha: 0 };
}

/**
 * Estado del gemelo: un solo movimiento activo, con duración autorizada; STOP inmediato.
 * Integración por pasos con delta acotado; la duración se respeta exactamente (sin deriva).
 */
export class EstadoGemelo {
  pose = poseInicial();
  ultimoTope = "";
  #activo = null;           // { comando, efecto, restante }
  #vel;

  constructor(velocidades = VELOCIDADES) { this.#vel = { ...velocidades }; }

  get activo() { return this.#activo?.comando ?? null; }
  get velocidades() { return { ...this.#vel }; }
  /** Aplica velocidades calibradas (mm/s y °/s). */
  setVelocidades(v) { this.#vel = { ...this.#vel, ...v }; }
  get restanteS() { return this.#activo?.restante ?? 0; }

  /** Inicia un movimiento por `duracionS` (reemplaza al anterior). Devuelve false si no anima. */
  aplicar(comando, duracionS) {
    if (comando === "DETENER") { this.detener(); return true; }
    const efecto = EFECTOS[comando];
    if (!efecto || !(duracionS > 0)) return false;
    this.#activo = { comando, efecto, restante: Math.min(duracionS, 5) };
    return true;
  }

  detener() { this.#activo = null; }

  /** Avanza dt segundos (acotado). Devuelve true si algo se movió. */
  paso(dtS) {
    if (!this.#activo || !(dtS > 0)) return false;
    const dt = Math.min(dtS, DELTA_MAX_S, this.#activo.restante);
    const e = this.#activo.efecto;
    const p = this.pose;
    const V = this.#vel;
    const { separacion } = { separacion: v(MEDIDAS.oruga.separacionCentros) };
    let vIzq = 0; let vDer = 0;                                   // mm/s de cada oruga
    if (e.avance) { vIzq = vDer = e.avance * V.avance; }
    if (e.giro) { const w = rad(e.giro * V.giro); vIzq = -w * separacion / 2; vDer = w * separacion / 2; }
    if (vIzq || vDer) {
      // Desplazamiento diferencial: v = (vI + vD)/2, ω = (vD − vI)/separación (giro + a la izquierda).
      const vel = (vIzq + vDer) / 2;
      const w = (vDer - vIzq) / separacion;
      const rumboMedio = p.rumbo + (w * dt) / 2;
      p.x += vel * dt * Math.cos(rumboMedio);
      p.z -= vel * dt * Math.sin(rumboMedio);
      p.rumbo = Math.atan2(Math.sin(p.rumbo + w * dt), Math.cos(p.rumbo + w * dt));   // sin deriva acumulada
      const { perimetro } = geometriaOruga();
      p.orugaIzquierda = (((p.orugaIzquierda + (vIzq * dt) / perimetro) % 1) + 1) % 1;
      p.orugaDerecha = (((p.orugaDerecha + (vDer * dt) / perimetro) % 1) + 1) % 1;
    }
    if (e.cabina) p.giroCabina = normalizarGrados(p.giroCabina + e.cabina * V.cabina * dt);
    for (const art of ["brazoPrincipal", "brazoSecundario", "cucharon"]) {
      if (!e[art]) continue;
      const nuevo = limitar(art, p[art] + e[art] * V.brazo * dt);
      const prueba = { brazoPrincipal: p.brazoPrincipal, brazoSecundario: p.brazoSecundario, cucharon: p.cucharon, [art]: nuevo };
      const valida = poseValida(prueba);
      if (!valida.ok) {                       // tope físico: no atraviesa suelo ni cuerpo; termina el movimiento
        this.ultimoTope = valida.motivo;
        this.#activo = null;
        return true;
      }
      if (nuevo === p[art] && (nuevo === ARTICULACIONES[art].min || nuevo === ARTICULACIONES[art].max)) this.ultimoTope = `${art} en su límite`;
      p[art] = nuevo;
    }
    this.#activo.restante -= dt;
    if (this.#activo.restante <= 1e-9) this.#activo = null;
    return true;
  }
}
