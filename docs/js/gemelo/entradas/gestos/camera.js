// Cámara: pide permiso explícito (solo al pulsar «Iniciar cámara»), muestra el video LOCALMENTE y
// libera las pistas al detener. No graba ni transmite video: los fotogramas solo van al modelo
// que corre en este navegador.

const ERRORES = {
  NotAllowedError: "Permiso de cámara denegado. Habilítalo en el candado de la barra de direcciones.",
  NotFoundError: "No se encontró ninguna cámara.",
  NotReadableError: "La cámara está ocupada por otra aplicación.",
  OverconstrainedError: "La cámara no admite la resolución pedida.",
  SecurityError: "La cámara solo funciona en HTTPS o en localhost.",
};

export class Camara {
  #video;
  #flujo = null;

  /** @param {HTMLVideoElement} video */
  constructor(video) {
    this.#video = video;
  }

  get activa() { return this.#flujo !== null; }
  get aspecto() {
    const { videoWidth: w, videoHeight: h } = this.#video;
    return w && h ? w / h : 4 / 3;
  }

  async iniciar() {
    if (this.#flujo) return;
    if (!navigator.mediaDevices?.getUserMedia) {
      throw new Error(window.isSecureContext ? "Este navegador no permite acceder a la cámara." : ERRORES.SecurityError);
    }
    try {
      this.#flujo = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: { facingMode: "user", width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 30, max: 30 } },
      });
    } catch (e) {
      this.#flujo = null;
      throw new Error(ERRORES[e?.name] ?? `No se pudo abrir la cámara (${e?.name ?? "error"}).`);
    }
    this.#video.srcObject = this.#flujo;
    this.#video.muted = true;
    this.#video.playsInline = true;
    await this.#video.play();
    if (!this.#video.videoWidth) {
      await new Promise((ok) => this.#video.addEventListener("loadedmetadata", ok, { once: true }));
    }
    // Si el usuario revoca el permiso o desconecta la cámara, la pista termina.
    for (const pista of this.#flujo.getVideoTracks()) pista.addEventListener("ended", () => this.alTerminar?.());
  }

  detener() {
    if (this.#flujo) for (const pista of this.#flujo.getTracks()) pista.stop();
    this.#flujo = null;
    this.#video.pause();
    this.#video.srcObject = null;
  }

  /** @type {(() => void) | undefined} */
  alTerminar;
}
