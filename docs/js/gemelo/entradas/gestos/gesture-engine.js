// Motor de gestos PURO: recibe landmarks (21 puntos por mano) y devuelve una PROPUESTA de comando.
// No usa DOM, cámara ni red: se puede reutilizar tal cual en la app de CONTROL y probar con
// landmarks sintéticos (tests/gesture-engine.test.mjs).
//
// Coordenadas de entrada (MediaPipe): x, y normalizados 0..1 (origen arriba-izquierda de la imagen
// SIN espejo), z relativo a la muñeca con escala aproximada a la de x.
// Internamente se pasan a la VISTA DEL USUARIO (espejo) para que «derecha» signifique la derecha de
// la persona, y se corrige la relación de aspecto para medir ángulos reales.

export const P = Object.freeze({
  MUNECA: 0,
  PULGAR_CMC: 1, PULGAR_MCP: 2, PULGAR_IP: 3, PULGAR_PUNTA: 4,
  INDICE_MCP: 5, INDICE_PIP: 6, INDICE_DIP: 7, INDICE_PUNTA: 8,
  MEDIO_MCP: 9, MEDIO_PIP: 10, MEDIO_DIP: 11, MEDIO_PUNTA: 12,
  ANULAR_MCP: 13, ANULAR_PIP: 14, ANULAR_DIP: 15, ANULAR_PUNTA: 16,
  MENIQUE_MCP: 17, MENIQUE_PIP: 18, MENIQUE_DIP: 19, MENIQUE_PUNTA: 20,
});

/** Conexiones de la mano para dibujar (mismo esquema que HandLandmarker.HAND_CONNECTIONS). */
export const CONEXIONES = Object.freeze([
  [0, 1], [1, 2], [2, 3], [3, 4], [0, 5], [5, 6], [6, 7], [7, 8], [5, 9], [9, 10], [10, 11], [11, 12],
  [9, 13], [13, 14], [14, 15], [15, 16], [13, 17], [0, 17], [17, 18], [18, 19], [19, 20],
]);

const DEDOS = Object.freeze({
  indice: [P.INDICE_MCP, P.INDICE_PIP, P.INDICE_PUNTA],
  medio: [P.MEDIO_MCP, P.MEDIO_PIP, P.MEDIO_PUNTA],
  anular: [P.ANULAR_MCP, P.ANULAR_PIP, P.ANULAR_PUNTA],
  menique: [P.MENIQUE_MCP, P.MENIQUE_PIP, P.MENIQUE_PUNTA],
});

/** Umbrales ajustables (grados o fracciones del tamaño de la palma). */
export const UMBRALES_DEFECTO = Object.freeze({
  // Mano izquierda: desplazamiento por inclinación respecto al centro calibrado.
  giroActivar: 25, giroLiberar: 15,          // inclinación lateral (roll), grados
  avanceActivar: 25, avanceLiberar: 15,      // inclinación hacia/desde la cámara (pitch), grados
  alturaActivar: 0.9, alturaLiberar: 0.6,    // modo «altura»: desplazamiento vertical en palmas
  dominancia: 1.5,                           // un eje debe superar al otro 1.5× o el gesto es ambiguo
  // Dedos: ángulo en la articulación PIP (180° = recto). Histéresis entre ambos valores.
  dedoExtendido: 160, dedoDoblado: 130,
  pulgarExtendido: 150, pulgarDoblado: 125,
  pulgarSeparacion: 0.55,                    // distancia punta del pulgar–MCP del índice / palma
  pulgarLateral: 0.35,                       // desplazamiento lateral del pulgar / palma para la cabina
  pinzaEntrar: 0.22, pinzaSalir: 0.32,       // distancia pulgar(4)–índice(8) / palma
});

/** Gesto → comando del catálogo real (nombres de sp_obtener_comandos_vehiculo). */
export const TABLA_GESTOS = Object.freeze({
  izquierda: {
    INCLINAR_ADELANTE: "ADELANTE",
    INCLINAR_ATRAS: "ATRAS",
    INCLINAR_IZQUIERDA: "GIRAR_IZQUIERDA",
    INCLINAR_DERECHA: "GIRAR_DERECHA",
  },
  derecha: {
    INDICE: "SUBIR_BRAZO",
    INDICE_MEDIO: "BAJAR_BRAZO",
    PULGAR_IZQUIERDA: "GIRAR_CABINA_IZQUIERDA",
    PULGAR_DERECHA: "GIRAR_CABINA_DERECHA",
    PINZA: "LUZ",                              // pulso: se envía una vez por gesto
  },
  paro: "DETENER",
});

export const COMANDOS_PULSO = Object.freeze(new Set(["LUZ"]));

// ------------------------------------------------------------------ geometría (pura)
export function aVistaUsuario(puntos, aspecto, espejo = true) {
  // El espejo solo invierte x; z (profundidad) no cambia.
  return puntos.map((p) => ({ x: (espejo ? 1 - p.x : p.x) * aspecto, y: p.y, z: (p.z ?? 0) * aspecto }));
}

export function distancia(a, b) {
  return Math.hypot(a.x - b.x, a.y - b.y, (a.z ?? 0) - (b.z ?? 0));
}

export function distancia2D(a, b) {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

/** Ángulo en grados en el vértice b del triángulo a-b-c (180 = alineados). */
export function angulo(a, b, c) {
  const u = { x: a.x - b.x, y: a.y - b.y, z: (a.z ?? 0) - (b.z ?? 0) };
  const v = { x: c.x - b.x, y: c.y - b.y, z: (c.z ?? 0) - (b.z ?? 0) };
  const nu = Math.hypot(u.x, u.y, u.z);
  const nv = Math.hypot(v.x, v.y, v.z);
  if (nu === 0 || nv === 0) return 180;
  const cos = (u.x * v.x + u.y * v.y + u.z * v.z) / (nu * nv);
  return (Math.acos(Math.min(1, Math.max(-1, cos))) * 180) / Math.PI;
}

/** Tamaño de la palma: muñeca(0) a MCP medio(9) en 3D (no cambia al inclinar la mano). */
export function tamanoPalma(pts) {
  return Math.max(1e-6, distancia(pts[P.MUNECA], pts[P.MEDIO_MCP]));
}

/** Vector muñeca(0) → MCP medio(9): inclinación lateral (roll) y hacia la cámara (pitch). */
export function inclinacion(pts) {
  const m = pts[P.MUNECA];
  const c = pts[P.MEDIO_MCP];
  const dx = c.x - m.x;
  const dy = c.y - m.y;                         // negativo = hacia arriba en la imagen
  const dz = (c.z ?? 0) - (m.z ?? 0);           // negativo = más cerca de la cámara
  const largo2D = Math.hypot(dx, dy);
  return {
    giro: (Math.atan2(dx, -dy) * 180) / Math.PI,          // + = inclinada a la derecha de la persona
    avance: (Math.atan2(-dz, largo2D) * 180) / Math.PI,   // + = dedos hacia la cámara
    altura: m.y / tamanoPalma(pts),                        // posición vertical en «palmas»
  };
}

function conHisteresis(valor, previo, umbralActivar, umbralLiberar) {
  if (previo === true) return valor >= umbralLiberar;
  if (previo === false) return valor >= umbralActivar;
  return valor >= (umbralActivar + umbralLiberar) / 2;
}

// ------------------------------------------------------------------ motor (con estado mínimo)
export class MotorGestos {
  #u;
  #modoAvance;
  #centro = null;                    // calibración de la mano izquierda
  #memoria = { Izquierda: {}, Derecha: {} };   // histéresis por mano

  /** @param {{umbrales?: object, modoAvance?: "inclinacion"|"altura"}} [opciones] */
  constructor({ umbrales = {}, modoAvance = "inclinacion" } = {}) {
    this.#u = { ...UMBRALES_DEFECTO, ...umbrales };
    this.#modoAvance = modoAvance;
  }

  get umbrales() { return { ...this.#u }; }
  get calibrado() { return this.#centro !== null; }
  get centro() { return this.#centro ? { ...this.#centro } : null; }
  get modoAvance() { return this.#modoAvance; }

  ajustar(umbrales) { this.#u = { ...this.#u, ...umbrales }; }
  usarModoAvance(modo) { this.#modoAvance = modo === "altura" ? "altura" : "inclinacion"; }
  reiniciar() { this.#memoria = { Izquierda: {}, Derecha: {} }; }

  /**
   * Toma la postura actual de la mano IZQUIERDA abierta como centro (posición neutra).
   * @returns {{ok: boolean, mensaje: string}}
   */
  calibrar(manos, aspecto, espejo = true) {
    const izq = manos.filter((m) => m.lateralidad === "Izquierda");
    if (izq.length !== 1) return { ok: false, mensaje: "Muestra solo una mano izquierda abierta frente a la cámara." };
    const pts = aVistaUsuario(izq[0].puntos, aspecto, espejo);
    const extendidos = Object.values(DEDOS).filter(([a, b, c]) => angulo(pts[a], pts[b], pts[c]) >= this.#u.dedoExtendido).length;
    if (extendidos < 3) return { ok: false, mensaje: "Abre la mano izquierda (dedos extendidos) para calibrar." };
    this.#centro = inclinacion(pts);
    this.reiniciar();
    return { ok: true, mensaje: `Centro calibrado: giro ${this.#centro.giro.toFixed(0)}°, avance ${this.#centro.avance.toFixed(0)}°.` };
  }

  /**
   * @param {{lateralidad: "Izquierda"|"Derecha", confianza: number, puntos: {x:number,y:number,z:number}[]}[]} manos
   * @param {number} aspecto  ancho/alto del fotograma
   * @param {boolean} [espejo]
   * @returns {{tipo: string, comando: string|null, motivo: string, manos: object[]}}
   */
  interpretar(manos, aspecto, espejo = true) {
    const lecturas = manos.filter((m) => m?.puntos?.length === 21).map((m) => {
      const pts = aVistaUsuario(m.puntos, aspecto, espejo);
      const g = m.lateralidad === "Izquierda" ? this.#izquierda(pts) : this.#derecha(pts);
      return { lateralidad: m.lateralidad, confianzaLateralidad: m.confianza, ...g };
    });
    const vistos = new Set(lecturas.map((l) => l.lateralidad));
    for (const lado of ["Izquierda", "Derecha"]) if (!vistos.has(lado)) this.#memoria[lado] = {};
    return { ...this.#combinar(lecturas), manos: lecturas };
  }

  // ---------------- mano izquierda: desplazamiento ----------------
  #izquierda(pts) {
    const mem = this.#memoria.Izquierda;
    const dedos = this.#estadoDedos(pts, mem);
    const extendidos = Object.values(dedos).filter(Boolean).length;
    if (extendidos === 0) return this.#lectura("PUNO", null, "NEUTRO", 1, { dedos });
    if (extendidos < 3) return this.#lectura("MANO_PARCIAL", null, "AMBIGUO", 0.3, { dedos });
    if (!this.#centro) return this.#lectura("SIN_CALIBRAR", null, "NEUTRO", 0, { dedos });

    const i = inclinacion(pts);
    const dGiro = i.giro - this.#centro.giro;
    const dAvance = this.#modoAvance === "altura" ? this.#centro.altura - i.altura : i.avance - this.#centro.avance;
    const [actAv, libAv] = this.#modoAvance === "altura"
      ? [this.#u.alturaActivar, this.#u.alturaLiberar] : [this.#u.avanceActivar, this.#u.avanceLiberar];

    // Histéresis: el eje que ya estaba activo se libera con el umbral menor (zona muerta entre ambos).
    const giroActivo = conHisteresis(Math.abs(dGiro), mem.eje === "giro", this.#u.giroActivar, this.#u.giroLiberar);
    const avanceActivo = conHisteresis(Math.abs(dAvance), mem.eje === "avance", actAv, libAv);
    const metricas = { dGiro, dAvance, dedos };

    let eje = null;
    if (giroActivo && avanceActivo) {
      const rGiro = Math.abs(dGiro) / this.#u.giroActivar;
      const rAvance = Math.abs(dAvance) / actAv;
      if (rGiro >= rAvance * this.#u.dominancia) eje = "giro";
      else if (rAvance >= rGiro * this.#u.dominancia) eje = "avance";
      else {
        mem.eje = null;
        return this.#lectura("INCLINACION_AMBIGUA", null, "AMBIGUO", 0.2, metricas);
      }
    } else if (giroActivo) eje = "giro";
    else if (avanceActivo) eje = "avance";
    mem.eje = eje;
    if (!eje) return this.#lectura("NEUTRA", null, "NEUTRO", 1, metricas);

    const gesto = eje === "giro"
      ? (dGiro > 0 ? "INCLINAR_DERECHA" : "INCLINAR_IZQUIERDA")
      : (dAvance > 0 ? "INCLINAR_ADELANTE" : "INCLINAR_ATRAS");
    const magnitud = eje === "giro" ? Math.abs(dGiro) / this.#u.giroActivar : Math.abs(dAvance) / actAv;
    return this.#lectura(gesto, TABLA_GESTOS.izquierda[gesto], "MOVIMIENTO", Math.min(1, magnitud / 2), metricas);
  }

  // ---------------- mano derecha: mecanismos ----------------
  #derecha(pts) {
    const mem = this.#memoria.Derecha;
    const palma = tamanoPalma(pts);
    const dedos = this.#estadoDedos(pts, mem);
    const pinzaDist = distancia(pts[P.PULGAR_PUNTA], pts[P.INDICE_PUNTA]) / palma;
    mem.pinza = mem.pinza ? pinzaDist <= this.#u.pinzaSalir : pinzaDist <= this.#u.pinzaEntrar;
    const anguloPulgar = angulo(pts[P.PULGAR_MCP], pts[P.PULGAR_IP], pts[P.PULGAR_PUNTA]);
    const separacion = distancia(pts[P.PULGAR_PUNTA], pts[P.INDICE_MCP]) / palma;
    mem.pulgar = conHisteresis(anguloPulgar, mem.pulgar, this.#u.pulgarExtendido, this.#u.pulgarDoblado)
      && separacion >= this.#u.pulgarSeparacion;
    const metricas = { dedos, pulgar: mem.pulgar, pinza: Number(pinzaDist.toFixed(2)) };
    const { indice, medio, anular, menique } = dedos;
    const n = [indice, medio, anular, menique].filter(Boolean).length;

    if (mem.pinza && !medio && !anular && !menique) {
      return this.#lectura("PINZA", TABLA_GESTOS.derecha.PINZA, "PULSO", 1 - Math.min(1, pinzaDist / this.#u.pinzaSalir), metricas);
    }
    if (n === 4) return this.#lectura("ABIERTA", null, "NEUTRO", 1, metricas);
    if (n === 0 && !mem.pulgar) return this.#lectura("PUNO", null, "NEUTRO", 1, metricas);
    if (n === 0 && mem.pulgar) {
      const lateral = (pts[P.PULGAR_PUNTA].x - pts[P.PULGAR_MCP].x) / palma;
      metricas.pulgarLateral = Number(lateral.toFixed(2));
      if (lateral >= this.#u.pulgarLateral) {
        return this.#lectura("PULGAR_DERECHA", TABLA_GESTOS.derecha.PULGAR_DERECHA, "MOVIMIENTO", Math.min(1, lateral), metricas);
      }
      if (lateral <= -this.#u.pulgarLateral) {
        return this.#lectura("PULGAR_IZQUIERDA", TABLA_GESTOS.derecha.PULGAR_IZQUIERDA, "MOVIMIENTO", Math.min(1, -lateral), metricas);
      }
      return this.#lectura("PULGAR_VERTICAL", null, "AMBIGUO", 0.3, metricas);
    }
    if (!mem.pulgar && indice && !medio && !anular && !menique) {
      return this.#lectura("INDICE", TABLA_GESTOS.derecha.INDICE, "MOVIMIENTO", 0.9, metricas);
    }
    if (!mem.pulgar && indice && medio && !anular && !menique) {
      return this.#lectura("INDICE_MEDIO", TABLA_GESTOS.derecha.INDICE_MEDIO, "MOVIMIENTO", 0.9, metricas);
    }
    return this.#lectura("POSTURA_AMBIGUA", null, "AMBIGUO", 0.2, metricas);
  }

  #estadoDedos(pts, mem) {
    mem.dedos ??= {};
    const estado = {};
    for (const [nombre, [a, b, c]] of Object.entries(DEDOS)) {
      estado[nombre] = conHisteresis(angulo(pts[a], pts[b], pts[c]), mem.dedos[nombre], this.#u.dedoExtendido, this.#u.dedoDoblado);
      mem.dedos[nombre] = estado[nombre];
    }
    return estado;
  }

  #lectura(gesto, comando, tipo, puntuacion, metricas) {
    // «puntuacionHeuristica»: qué tan claro es el gesto según los umbrales; NO es una probabilidad
    // del modelo ni la confianza de lateralidad.
    return { gesto, comando, tipo, puntuacionHeuristica: Number(Math.max(0, puntuacion).toFixed(2)), metricas };
  }

  // ---------------- combinación de ambas manos ----------------
  #combinar(lecturas) {
    if (!lecturas.length) return { tipo: "SIN_MANOS", comando: null, motivo: "Sin manos detectadas" };
    const izq = lecturas.filter((l) => l.lateralidad === "Izquierda");
    const der = lecturas.filter((l) => l.lateralidad === "Derecha");
    if (izq.length > 1 || der.length > 1) {
      return { tipo: "AMBIGUO", comando: null, motivo: "Dos manos con la misma lateralidad" };
    }
    const [i] = izq;
    const [d] = der;
    if (i?.gesto === "PUNO" && d?.gesto === "PUNO") {
      return { tipo: "PARO", comando: TABLA_GESTOS.paro, motivo: "Ambos puños: paro prioritario" };
    }
    if (i?.tipo === "AMBIGUO" || d?.tipo === "AMBIGUO") {
      return { tipo: "AMBIGUO", comando: null, motivo: `Gesto ambiguo (${(i?.tipo === "AMBIGUO" ? i : d).gesto})` };
    }
    const mueveIzq = i?.tipo === "MOVIMIENTO";
    const accionDer = d?.tipo === "MOVIMIENTO" || d?.tipo === "PULSO";
    if (mueveIzq && accionDer) {
      return { tipo: "CONFLICTO", comando: TABLA_GESTOS.paro, motivo: `Conflicto: ${i.comando} y ${d.comando} a la vez` };
    }
    if (mueveIzq) return { tipo: "MOVIMIENTO", comando: i.comando, motivo: `Mano izquierda: ${i.gesto}` };
    if (d?.tipo === "MOVIMIENTO") return { tipo: "MOVIMIENTO", comando: d.comando, motivo: `Mano derecha: ${d.gesto}` };
    if (d?.tipo === "PULSO") return { tipo: "PULSO", comando: d.comando, motivo: `Mano derecha: ${d.gesto}` };
    return { tipo: "NEUTRO", comando: null, motivo: "Manos en posición neutra" };
  }
}
