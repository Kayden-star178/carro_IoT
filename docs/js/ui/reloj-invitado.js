// Cuenta regresiva de la sesión de invitado (en el encabezado). La hora de fin se calcula con los
// segundos que informa el servidor, no con el reloj del celular (que puede estar adelantado).
import { Emisor } from "../utils/emisor.js";

export class RelojInvitado extends Emisor {
  #elemento;
  #fin = 0;
  #temporizador = null;
  #avisado = false;

  constructor(elemento) {
    super();
    this.#elemento = elemento;
  }

  iniciar(segundosRestantes) {
    this.#fin = Date.now() + Math.max(0, segundosRestantes) * 1000;
    this.#elemento.hidden = false;
    clearInterval(this.#temporizador);
    this.#tic();
    this.#temporizador = setInterval(() => this.#tic(), 500);
  }

  detener() {
    clearInterval(this.#temporizador);
  }

  get restantes() {
    return Math.max(0, Math.ceil((this.#fin - Date.now()) / 1000));
  }

  #tic() {
    const s = this.restantes;
    this.#elemento.textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
    this.#elemento.dataset.estado = s <= 15 ? "mal" : s <= 60 ? "aviso" : "ok";
    this.#elemento.setAttribute("aria-label", `Quedan ${s} segundos de prueba`);
    if (s <= 60 && !this.#avisado) {
      this.#avisado = true;
      this.emit("ultimo_minuto");
    }
    if (s === 0) {
      this.detener();
      this.emit("fin");
    }
  }
}
