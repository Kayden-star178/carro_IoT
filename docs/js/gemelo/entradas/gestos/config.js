// Configuración de MediaPipe para la entrada de gestos dentro de Control (copiada de la práctica 5.1).
export const CONFIG = Object.freeze({
  MEDIAPIPE: Object.freeze({
    BUNDLE: "./vendor/mediapipe/vision_bundle.mjs",   // relativo a la página de Control (Apache-2.0)
    WASM: "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.3.0/wasm",
    MODELO: "https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task",
    NUM_MANOS: 2, CONFIANZA_DETECCION: 0.6, CONFIANZA_PRESENCIA: 0.6, CONFIANZA_SEGUIMIENTO: 0.5,
    FPS_MAX: 30, ESPEJO: true,
  }),
});
