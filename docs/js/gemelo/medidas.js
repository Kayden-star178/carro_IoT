// Medidas del gemelo digital de la excavadora YIGONG YG 258C (la unidad física de la práctica).
// Unidades: milímetros. Ejes del vehículo: x hacia adelante, y hacia arriba, z hacia la DERECHA.
// Origen: centro de las orugas, a nivel del suelo (el eje de giro de la cabina pasa por x = z = 0).
//
// fuente:
//   "fabricante"  → ficha del producto (29 × 27.5 × 10.5 cm, orugas de 16 cm)
//   "estimada"    → proporción tomada de las fotos de la unidad real (sin regla, incertidumbre ± 8–12 mm)
//   "supuesto"    → no se ve ni se midió; debe confirmarse con el vehículo real
// Ninguna medida estimada o supuesta habilita el modo REAL.

export const FUENTES = Object.freeze({ fabricante: "fabricante", estimada: "estimada", supuesto: "supuesto" });

const m = (valor, fuente, nota = "") => Object.freeze({ valor, fuente, nota });

// Las medidas "estimada" salen de las fotos de la unidad real (lado izquierdo, lado derecho, frente y arriba,
// 11/12/2026), escaladas con el largo de oruga (160 mm) y el ancho exterior (105 mm) del fabricante.
// Las dos fotos laterales coinciden entre sí en ±5 mm. Sin regla en las fotos: incertidumbre ± 8–12 mm.
export const MEDIDAS = Object.freeze({
  total: Object.freeze({
    largo: m(290, "fabricante", "pose de la ficha del producto (desconocida); no se usa para ajustar el modelo"),
    alto: m(275, "fabricante", "pose de la ficha del producto (desconocida); no se usa para ajustar el modelo"),
    ancho: m(105, "fabricante", "ancho exterior de las dos orugas"),
  }),
  reposo: Object.freeze({
    largo: m(350, "estimada", "pose de reposo de las fotos: de la parte trasera de la plataforma al dorso del cucharón"),
    alto: m(245, "estimada", "pose de reposo de las fotos: del suelo a lo alto del brazo"),
  }),
  oruga: Object.freeze({
    largo: m(160, "fabricante"),
    ancho: m(25, "estimada", "foto de frente"),
    alto: m(44, "estimada", "fotos laterales"),
    separacionCentros: m(80, "estimada", "= ancho total − ancho de oruga"),
    ruedas: m(5, "estimada", "rodillos bajo el bastidor"),
  }),
  chasis: Object.freeze({
    largo: m(72, "estimada"), ancho: m(50, "estimada"), alto: m(40, "estimada"), base: m(14, "estimada"),
  }),
  plataforma: Object.freeze({
    alturaGiro: m(58, "estimada", "altura del plano de giro (base gris de la carrocería) sobre el suelo"),
    largo: m(153, "estimada"), ancho: m(96, "estimada"), alto: m(54, "estimada", "carrocería amarilla, sin el capó"),
    voladizoTrasero: m(95, "estimada", "distancia del eje de giro a la parte trasera"),
  }),
  cabina: Object.freeze({
    largo: m(51, "estimada"), ancho: m(36, "estimada"), alto: m(58, "estimada"),
    frente: m(58, "estimada", "x del frente de la cabina"),
    lado: m(-48, "estimada", "z del costado exterior (lado izquierdo)"),
  }),
  cubierta: Object.freeze({
    largo: m(52, "estimada", "capó gris del motor, arriba atrás"), ancho: m(60, "estimada"), alto: m(18, "estimada"),
    inclinacion: m(0, "estimada", "grados; el capó está cerrado en las fotos"),
  }),
  brazo: Object.freeze({
    pivote: Object.freeze({ x: m(25, "estimada"), y: m(108, "estimada"), z: m(12, "estimada", "pie del brazo a la derecha de la cabina") }),
    codo: Object.freeze({ x: m(42, "estimada"), y: m(205, "estimada") }),
    pasadorAntebrazo: Object.freeze({ x: m(140, "estimada"), y: m(228, "estimada") }),
    grosor: m(22, "estimada"), ancho: m(16, "estimada"),
  }),
  antebrazo: Object.freeze({
    pasadorCucharon: Object.freeze({ x: m(208, "estimada"), y: m(163, "estimada") }),
    extensionSuperior: m(10, "estimada", "prolongación sobre el pasador, donde empuja su pistón"),
    grosor: m(15, "estimada"), ancho: m(14, "estimada"),
  }),
  cucharon: Object.freeze({
    largo: m(45, "estimada", "del pasador a la punta de los dientes"), ancho: m(42, "estimada"), alto: m(46, "estimada", "fondo, del filo al dorso"),
    dientes: m(5, "estimada"),
  }),
  pistones: Object.freeze({
    carrera: m(30, "supuesto", "diferencia entre largo extendido y retraído de cada pistón"),
    biela: m(0, "supuesto", "la biela del cucharón se simplifica: pistón directo al cucharón"),
  }),
});

/** Valor en metros (Three.js trabaja en metros: escala real 1:1). */
export const mm = (dato) => (typeof dato === "number" ? dato : dato.valor) / 1000;

/** Lista plana para la tabla de medidas: [{parte, medida, valor, fuente, nota}]. */
export function tablaMedidas() {
  const filas = [];
  const recorrer = (obj, ruta) => {
    for (const [k, v] of Object.entries(obj)) {
      if (v && typeof v === "object" && "valor" in v) filas.push({ parte: ruta[0], medida: [...ruta.slice(1), k].join("."), valor: v.valor, fuente: v.fuente, nota: v.nota });
      else if (v && typeof v === "object") recorrer(v, [...ruta, k]);
    }
  };
  for (const [parte, v] of Object.entries(MEDIDAS)) recorrer(v, [parte]);
  return filas;
}
