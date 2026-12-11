// Medidas del gemelo digital de la excavadora YIGONG YG 258C (la unidad física de la práctica).
// Unidades: milímetros. Ejes del vehículo: x hacia adelante, y hacia arriba, z hacia la DERECHA.
// Origen: centro de las orugas, a nivel del suelo (el eje de giro de la cabina pasa por x = z = 0).
//
// fuente:
//   "fabricante"  → ficha del producto (29 × 27.5 × 10.5 cm, orugas de 16 cm)
//   "estimada"    → proporción tomada de la foto del fabricante (perspectiva, incertidumbre ± 10–15 mm)
//   "supuesto"    → no se ve ni se midió; debe confirmarse con el vehículo real
// Ninguna medida estimada o supuesta habilita el modo REAL.

export const FUENTES = Object.freeze({ fabricante: "fabricante", estimada: "estimada", supuesto: "supuesto" });

const m = (valor, fuente, nota = "") => Object.freeze({ valor, fuente, nota });

export const MEDIDAS = Object.freeze({
  total: Object.freeze({
    largo: m(290, "fabricante", "de la parte trasera de la plataforma al frente del cucharón, en la pose de la foto"),
    alto: m(275, "fabricante", "del suelo a lo alto del brazo principal, en la pose de la foto"),
    ancho: m(105, "fabricante", "ancho exterior de las dos orugas"),
  }),
  oruga: Object.freeze({
    largo: m(160, "fabricante"),
    ancho: m(26, "estimada"),
    alto: m(38, "estimada"),
    separacionCentros: m(79, "estimada", "= ancho total − ancho de oruga"),
    ruedas: m(7, "estimada", "rodillos visibles en la cara lateral"),
  }),
  chasis: Object.freeze({
    largo: m(112, "estimada"), ancho: m(54, "estimada"), alto: m(18, "estimada"), base: m(16, "estimada"),
  }),
  plataforma: Object.freeze({
    alturaGiro: m(42, "estimada", "altura del plano de giro sobre el suelo"),
    largo: m(150, "estimada"), ancho: m(100, "estimada"), alto: m(48, "estimada"),
    voladizoTrasero: m(85, "estimada", "distancia del eje de giro a la parte trasera"),
  }),
  cabina: Object.freeze({
    largo: m(52, "estimada"), ancho: m(44, "estimada"), alto: m(52, "estimada"),
    frente: m(66, "estimada", "x del frente de la cabina"),
    lado: m(-50, "estimada", "z del costado exterior (lado izquierdo)"),
  }),
  cubierta: Object.freeze({
    largo: m(58, "estimada"), ancho: m(48, "estimada"), inclinacion: m(62, "estimada", "grados; tapa gris levantada en la foto"),
  }),
  brazo: Object.freeze({
    pivote: Object.freeze({ x: m(40, "estimada"), y: m(100, "estimada"), z: m(8, "estimada") }),
    codo: Object.freeze({ x: m(95, "estimada"), y: m(255, "estimada") }),
    pasadorAntebrazo: Object.freeze({ x: m(182, "estimada", "ajustada para que el largo total cuadre con 290 mm"), y: m(240, "estimada") }),
    grosor: m(30, "estimada"), ancho: m(18, "estimada"),
  }),
  antebrazo: Object.freeze({
    pasadorCucharon: Object.freeze({ x: m(192, "estimada", "ajustada para que el largo total cuadre con 290 mm"), y: m(110, "estimada") }),
    extensionSuperior: m(26, "estimada", "prolongación sobre el pasador, donde empuja su pistón"),
    grosor: m(22, "estimada"), ancho: m(16, "estimada"),
  }),
  cucharon: Object.freeze({
    largo: m(58, "estimada"), ancho: m(46, "estimada"), alto: m(40, "estimada"),
  }),
  pistones: Object.freeze({
    carrera: m(30, "supuesto", "diferencia entre largo extendido y retraído de cada pistón"),
    biela: m(0, "supuesto", "la biela del cucharón se simplifica: pistón directo al cucharón hasta tener fotos"),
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
