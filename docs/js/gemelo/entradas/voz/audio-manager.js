// Captura de audio: getUserMedia + MediaRecorder con grabación EXPLÍCITA (botón), máximo 8 s y 2 MB,
// onda en vivo (AnalyserNode), detección de silencio, cancelación y liberación de pistas tras cada
// grabación. Antes de enviar se convierte a WAV PCM 16 bits, 16 kHz, mono (formato aceptado por
// Gemini y Whisper, y que el servidor puede medir). El audio no se guarda.

const CANDIDATOS_MIME = ["audio/webm;codecs=opus", "audio/ogg;codecs=opus", "audio/mp4", "audio/webm", "audio/ogg"];

/** Primer MIME soportado por MediaRecorder ('' = dejar que el navegador elija). */
export function elegirMime(soporta) {
  return CANDIDATOS_MIME.find((m) => { try { return soporta(m); } catch { return false; } }) ?? "";
}

/** RMS de un bloque de muestras en [-1, 1]. */
export function rms(muestras) {
  if (!muestras?.length) return 0;
  let s = 0;
  for (let i = 0; i < muestras.length; i++) s += muestras[i] * muestras[i];
  return Math.sqrt(s / muestras.length);
}

/** Codifica muestras mono Float32 [-1, 1] como WAV PCM 16 bits. */
export function codificarWav(muestras, frecuencia) {
  const n = muestras.length;
  const buf = new ArrayBuffer(44 + n * 2);
  const v = new DataView(buf);
  const txt = (o, s) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
  txt(0, "RIFF"); v.setUint32(4, 36 + n * 2, true); txt(8, "WAVE");
  txt(12, "fmt "); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, frecuencia, true); v.setUint32(28, frecuencia * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
  txt(36, "data"); v.setUint32(40, n * 2, true);
  for (let i = 0; i < n; i++) {
    const s = Math.max(-1, Math.min(1, muestras[i]));
    v.setInt16(44 + i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true);
  }
  return buf;
}

export class GestorAudio {
  #cfg;
  #flujo = null;
  #grabador = null;
  #trozos = [];
  #ctx = null;
  #analizador = null;
  #reloj = null;
  #inicio = 0;
  #picoRms = 0;
  #cancelado = false;
  #resolver = null;
  #rechazar = null;
  alNivel = null;      // (Float32Array forma de onda, rms) para dibujar

  constructor(cfg) { this.#cfg = cfg; }

  get grabando() { return this.#grabador?.state === "recording"; }
  get transcurridoMs() { return this.grabando ? performance.now() - this.#inicio : 0; }

  static soporte() {
    return {
      seguro: Boolean(globalThis.isSecureContext),
      microfono: Boolean(globalThis.navigator?.mediaDevices?.getUserMedia),
      grabador: typeof globalThis.MediaRecorder !== "undefined",
    };
  }

  /** Inicia la grabación (llamar desde un clic). Resuelve con {blob, mime, duracionMs, picoRms} al terminar. */
  async grabar() {
    if (this.grabando) throw new Error("Ya se está grabando.");
    const s = GestorAudio.soporte();
    if (!s.seguro) throw new Error("El micrófono solo funciona en HTTPS (o localhost).");
    if (!s.microfono || !s.grabador) throw new Error("Este navegador no permite grabar audio.");
    try {
      this.#flujo = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true }, video: false });
    } catch (e) {
      const m = { NotAllowedError: "Permiso de micrófono denegado.", NotFoundError: "No se encontró micrófono.", NotReadableError: "El micrófono está ocupado por otra aplicación." };
      throw new Error(m[e?.name] ?? `No se pudo abrir el micrófono (${e?.name ?? "error"}).`);
    }
    const mime = elegirMime((m) => MediaRecorder.isTypeSupported(m));
    this.#grabador = new MediaRecorder(this.#flujo, mime ? { mimeType: mime, audioBitsPerSecond: 64000 } : undefined);
    this.#trozos = [];
    this.#picoRms = 0;
    this.#cancelado = false;
    let bytes = 0;
    this.#grabador.addEventListener("dataavailable", (e) => {
      if (!e.data?.size) return;
      this.#trozos.push(e.data);
      bytes += e.data.size;
      if (bytes > this.#cfg.MAX_BYTES) this.detener();   // límite de 2 MB
    });
    const termino = new Promise((ok, mal) => { this.#resolver = ok; this.#rechazar = mal; });
    this.#grabador.addEventListener("stop", () => this.#alDetener(), { once: true });
    this.#grabador.addEventListener("error", (e) => { this.#liberar(); this.#rechazar?.(new Error(`Error del grabador: ${e.error?.name ?? "desconocido"}`)); }, { once: true });
    this.#medir();
    this.#grabador.start(250);
    this.#inicio = performance.now();
    this.#reloj = setTimeout(() => this.detener(), this.#cfg.MAX_MS);   // máximo 8 s
    return termino;
  }

  detener() {
    if (this.#grabador && this.#grabador.state !== "inactive") this.#grabador.stop();
  }

  /** Cancela: descarta lo grabado y libera el micrófono. */
  cancelar() {
    this.#cancelado = true;
    this.detener();
    this.#liberar();
  }

  #medir() {
    try {
      this.#ctx = new AudioContext();
      const fuente = this.#ctx.createMediaStreamSource(this.#flujo);
      this.#analizador = this.#ctx.createAnalyser();
      this.#analizador.fftSize = 1024;
      fuente.connect(this.#analizador);
      const datos = new Float32Array(this.#analizador.fftSize);
      const paso = () => {
        if (!this.#analizador) return;
        this.#analizador.getFloatTimeDomainData(datos);
        const r = rms(datos);
        if (this.grabando) this.#picoRms = Math.max(this.#picoRms, r);
        this.alNivel?.(datos, r);
        requestAnimationFrame(paso);
      };
      requestAnimationFrame(paso);
    } catch { /* sin AnalyserNode: se graba sin onda */ }
  }

  async #alDetener() {
    const duracionMs = Math.round(performance.now() - this.#inicio);
    const mime = this.#grabador?.mimeType || "audio/webm";
    const trozos = this.#trozos;
    this.#liberar();
    if (this.#cancelado) { this.#rechazar?.(Object.assign(new Error("Grabación cancelada."), { cancelada: true })); return; }
    const original = new Blob(trozos, { type: mime });
    this.#resolver?.({ blob: original, mime, duracionMs, picoRms: this.#picoRms });
  }

  #liberar() {
    clearTimeout(this.#reloj);
    this.#reloj = null;
    if (this.#flujo) for (const p of this.#flujo.getTracks()) p.stop();   // libera el micrófono
    this.#flujo = null;
    this.#analizador = null;
    this.#ctx?.close().catch(() => {});
    this.#ctx = null;
    this.#grabador = null;
  }
}

/** Convierte lo grabado a WAV 16 kHz mono. Si el navegador no puede decodificar, devuelve null. */
export async function aWav(blob, frecuencia = 16000) {
  try {
    const ctx = new AudioContext();
    const decodificado = await ctx.decodeAudioData(await blob.arrayBuffer());
    ctx.close().catch(() => {});
    const n = Math.max(1, Math.ceil(decodificado.duration * frecuencia));
    const off = new OfflineAudioContext(1, n, frecuencia);
    const fuente = off.createBufferSource();
    fuente.buffer = decodificado;
    fuente.connect(off.destination);
    fuente.start();
    const mezcla = await off.startRendering();
    const muestras = mezcla.getChannelData(0);
    return { blob: new Blob([codificarWav(muestras, frecuencia)], { type: "audio/wav" }), rms: rms(muestras), duracionMs: Math.round(decodificado.duration * 1000) };
  } catch {
    return null;
  }
}
