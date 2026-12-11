// Configuración pública de la aplicación de Control. NO contiene secretos: cada persona inicia
// sesión y el token vive solo en sessionStorage (ver domain/sesion-store.js).

const API_AWS = "https://carro-iot-ketzenia.duckdns.org";
const WS_AWS = "wss://carro-iot-ketzenia.duckdns.org";

// Solo para desarrollo: abrir la página local con ?api=local usa la API en localhost:8000.
const esLocal = ["localhost", "127.0.0.1"].includes(location.hostname);
const parametros = new URLSearchParams(location.search);
const usarApiLocal = esLocal && parametros.get("api") === "local";
const vehiculoLocal = Number.parseInt(parametros.get("vehiculo") ?? "", 10);

export const CONFIG = Object.freeze({
  API_BASE_URL: usarApiLocal ? "http://localhost:8000" : API_AWS,
  WS_BASE_URL: usarApiLocal ? "ws://localhost:8000" : WS_AWS,
  VEHICLE_ID: usarApiLocal && Number.isInteger(vehiculoLocal) ? vehiculoLocal : 2,
  ORIGEN: "WEB_CONTROL",            // valor de "origen" en POST /movimientos (patrón ^[A-Z][A-Z0-9_]+$)

  HTTP_TIMEOUT_MS: 8000,
  SALUD_INTERVALO_MS: 15000,        // comprobación periódica de GET /salud
  WS_PING_MS: 25000,                // el servidor responde "pong" al texto "ping"
  WS_REINTENTO_MIN_MS: 1000,
  WS_REINTENTO_MAX_MS: 15000,

  JOYSTICK_ZONA_NEUTRA: 0.35,       // fracción del radio sin dirección
  JOYSTICK_HISTERESIS: 0.15,        // margen para cambiar de eje sin "parpadeo"
  JOYSTICK_REPETIR_MS: 900,         // reenvío mientras se mantiene una dirección (0 = desactivado)

  // Monitoreo
  ZONA_HORARIA: "America/Mexico_City",   // las fechas del backend llegan en UTC sin zona; se muestran aquí
  HISTORIAL_ESPERA_MS: 300,              // agrupa eventos WSS seguidos en una sola consulta del historial
  HISTORIAL_MAX_FILAS: 10,
  TOLERANCIA_PERSISTENCIA_MS: 3000,      // margen para asociar un evento WSS con su registro de historial
});

// Rutas reales de la API (ver Swagger: /docs). No agregar rutas que no existan en el backend.
export const ENDPOINTS = Object.freeze({
  salud: () => "/salud",
  vehiculo: (idv) => `/vehiculos/${idv}`,
  estado: (idv) => `/vehiculos/${idv}/estado`,
  historial: (idv) => `/vehiculos/${idv}/historial`,
  comandos: (idv) => `/vehiculos/${idv}/comandos`,
  demos: (idv) => `/vehiculos/${idv}/demos`,
  ejecucionDemo: (idv) => `/vehiculos/${idv}/demos/ejecucion`,
  movimiento: (idv) => `/vehiculos/${idv}/movimientos`,
  iniciarDemo: (idv, idDemo) => `/vehiculos/${idv}/demos/${idDemo}/iniciar`,
  cancelarDemo: (idv) => `/vehiculos/${idv}/demos/cancelar`,
  websocket: (idv) => `/ws/vehiculos/${idv}`,
  ticketWs: (idv) => `/vehiculos/${idv}/ws-ticket`,
  demo: (idv, idDemo) => `/vehiculos/${idv}/demos/${idDemo}`,
  pasosDemo: (idv, idDemo) => `/vehiculos/${idv}/demos/${idDemo}/movimientos`,
  login: () => "/auth/login",
  logout: () => "/auth/logout",
  misVehiculos: () => "/mis-vehiculos",
  unidadesAdmin: () => "/admin/unidades",
  exhibicion: () => "/exhibicion",
  sesionInvitado: () => "/invitado/sesiones",
  miSesionInvitado: () => "/invitado/sesion",
  finalizarInvitado: () => "/invitado/sesion/finalizar",
});
