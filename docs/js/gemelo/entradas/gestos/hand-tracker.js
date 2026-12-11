// Seguimiento de manos con MediaPipe Tasks Vision (Hand Landmarker) en modo VIDEO, 2 manos.
// - Se carga desde jsDelivr con versión fija (1.3.0); el modelo .task desde storage.googleapis.com.
// - Intenta GPU y, si falla, CPU.
// - Procesa solo fotogramas NUEVOS, con marcas de tiempo monotónicas y límite de FPS.
// - Entrega lateralidad tal como la ve la PERSONA ("Izquierda"/"Derecha"): MediaPipe recibe la
//   imagen SIN espejo, así que su handedness ya corresponde a las manos del sujeto.
import { CONFIG } from "./config.js";

const TRADUCCION = { Left: "Izquierda", Right: "Derecha" };

export class RastreadorManos {
  #detector = null;
  #ultimoTiempoVideo = -1;
  #ultimaMarca = 0;
  #ultimaInferencia = 0;
  #delegado = null;

  get listo() { return this.#detector !== null; }
  get delegado() { return this.#delegado; }

  async cargar() {
    if (this.#detector) return;
    const mp = CONFIG.MEDIAPIPE;
    const { FilesetResolver, HandLandmarker } = await import(new URL(mp.BUNDLE, document.baseURI).href);
    const archivos = await FilesetResolver.forVisionTasks(mp.WASM);
    const opciones = (delegate) => ({
      baseOptions: { modelAssetPath: mp.MODELO, delegate },
      runningMode: "VIDEO",
      numHands: mp.NUM_MANOS,
      minHandDetectionConfidence: mp.CONFIANZA_DETECCION,
      minHandPresenceConfidence: mp.CONFIANZA_PRESENCIA,
      minTrackingConfidence: mp.CONFIANZA_SEGUIMIENTO,
    });
    try {
      this.#detector = await HandLandmarker.createFromOptions(archivos, opciones("GPU"));
      this.#delegado = "GPU";
    } catch {
      this.#detector = await HandLandmarker.createFromOptions(archivos, opciones("CPU"));
      this.#delegado = "CPU";
    }
  }

  /**
   * @param {HTMLVideoElement} video
   * @param {number} ahora performance.now()
   * @returns {null | {manos: {lateralidad: string, confianza: number, puntos: object[]}[], ms: number}}
   *   null si no hay fotograma nuevo o se superaría el límite de FPS.
   */
  detectar(video, ahora) {
    if (!this.#detector || video.readyState < 2) return null;
    if (video.currentTime === this.#ultimoTiempoVideo) return null;
    if (ahora - this.#ultimaInferencia < 1000 / CONFIG.MEDIAPIPE.FPS_MAX) return null;
    this.#ultimoTiempoVideo = video.currentTime;
    this.#ultimaInferencia = ahora;
    const marca = Math.max(this.#ultimaMarca + 1, Math.round(ahora));   // estrictamente creciente
    this.#ultimaMarca = marca;
    const t0 = performance.now();
    const r = this.#detector.detectForVideo(video, marca);
    return { manos: normalizar(r), ms: performance.now() - t0 };
  }

  cerrar() {
    try { this.#detector?.close(); } catch { /* ya cerrado */ }
    this.#detector = null;
    this.#ultimoTiempoVideo = -1;
  }
}

/** Convierte el resultado de MediaPipe al formato del motor de gestos. Exportada para pruebas. */
export function normalizar(resultado) {
  const marcas = resultado?.landmarks ?? [];
  const lados = resultado?.handedness ?? resultado?.handednesses ?? [];
  return marcas.map((puntos, i) => {
    const cat = lados[i]?.[0];
    return {
      lateralidad: TRADUCCION[cat?.categoryName] ?? "Desconocida",
      confianza: typeof cat?.score === "number" ? cat.score : 0,
      puntos: puntos.map((p) => ({ x: p.x, y: p.y, z: p.z ?? 0 })),
    };
  });
}
