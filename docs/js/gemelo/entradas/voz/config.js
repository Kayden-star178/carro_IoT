// Configuración de la entrada de voz dentro de Control (servicio /voice/* de la práctica 5.3,
// publicado detrás del mismo dominio de la API). Sin claves de IA.
import { CONFIG as BASE } from "../../../config.js";

export const CONFIG = Object.freeze({
  VOZ_BASE_URL: BASE.API_BASE_URL.startsWith("http://localhost") ? "http://localhost:8001" : BASE.API_BASE_URL,
  HTTP_TIMEOUT_MS: 8000,
  IA_TIMEOUT_MS: 25000,
  AUDIO: Object.freeze({ MAX_MS: 8000, MAX_BYTES: 2 * 1024 * 1024, FRECUENCIA_WAV: 16000, UMBRAL_SILENCIO: 0.01 }),
});

export const ENDPOINTS = Object.freeze({
  vozSalud: () => "/voice/salud",
  vozInterpretar: () => "/voice/interpret",
});
