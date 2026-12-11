// Último movimiento / estado reportado del vehículo.
// Fuentes reales:
//   - REST  GET /estado            -> fila de estado_vehiculo (guardada en RDS), fecha_actualizacion (UTC)
//   - WSS   movimiento_individual  -> publicado DESPUÉS del COMMIT de estado + historial
//   - WSS   demo_movimiento        -> paso de DEMO: actualiza estado_vehiculo pero NO historial
//   - WSS   estado_actual          -> estado leído de RDS al (re)conectar
//   - WSS   detener                -> fin seguro de una DEMO (estado, sin historial)
// Orden: solo se aplica un dato si no es más antiguo que el que se muestra. REST trae segundos
// enteros, WSS milisegundos; por eso REST se compara contra el segundo del dato actual.
import { Emisor } from "../utils/emisor.js";
import { fechaServidor } from "../utils/fecha.js";
import { entero, texto } from "../utils/validacion.js";

export const FUENTE = Object.freeze({
  REST: "rest",
  WSS_INDIVIDUAL: "wss_individual",
  WSS_DEMO: "wss_demo",
  WSS_ESTADO: "wss_estado",
});

const VENTANA_LOCAL_MS = 6000;   // un POST de esta pestaña se asocia a su evento si llega en ese lapso

export class UltimoMovimiento extends Emisor {
  #actual = null;
  #version = 0;               // ms del dato mostrado
  #local = null;              // último POST de esta pestaña {codigo, estado, t}
  #toleranciaMs;
  demo = { enEjecucion: false, nombre: null, fin: null };

  constructor(toleranciaPersistenciaMs) {
    super();
    this.#toleranciaMs = toleranciaPersistenciaMs;
  }

  get actual() {
    return this.#actual;
  }

  /** Estado leído por REST (GET /estado). */
  aplicarRest(respuesta) {
    if (!respuesta) return;
    this.demo.enEjecucion = respuesta.demo_en_ejecucion;
    if (!respuesta.registrado || !respuesta.estado) {
      if (!this.#actual) this.emit("cambio", null);
      return;
    }
    const e = respuesta.estado;
    const fecha = fechaServidor(e.fecha_actualizacion);
    const t = fecha?.getTime() ?? 0;
    // REST tiene precisión de segundos: se acepta si no es anterior al segundo del dato actual.
    if (t < Math.floor(this.#version / 1000) * 1000) return;
    // Mismo movimiento ya recibido por WSS (más preciso y con sus confirmaciones): se conserva.
    if (this.#mismoMovimiento(e.comando, e.codigo) && this.#actual.fuente !== FUENTE.REST &&
        t <= this.#version) return;
    this.#poner({
      comando: e.comando, codigo: e.codigo, fecha, fuente: FUENTE.REST,
      persistencia: "estado", http: null, demo: null,
    }, t);
  }

  /** Eventos WSS ya validados y filtrados por vehículo. */
  aplicarEvento(evento) {
    const d = evento.datos ?? {};
    const fechaEvento = fechaServidor(evento.marca_temporal);
    switch (evento.tipo) {
      case "movimiento_individual":
        this.#ponerSiNuevo({
          comando: evento.comando, codigo: evento.codigo, fecha: fechaEvento, fuente: FUENTE.WSS_INDIVIDUAL,
          persistencia: "confirmando", http: this.#origenHttp(evento.codigo), demo: null,
        });
        break;
      case "demo_movimiento":
        this.#ponerSiNuevo({
          comando: evento.comando, codigo: evento.codigo, fecha: fechaEvento, fuente: FUENTE.WSS_DEMO,
          persistencia: "solo_estado", http: null,
          demo: { indice: entero(d.indice, 0), total: entero(d.total, 0), duracion: entero(d.duracion_ms, 0), pausa: entero(d.pausa_ms, 0) },
        });
        break;
      case "detener":
        if (evento.comando) {
          this.#ponerSiNuevo({
            comando: evento.comando, codigo: evento.codigo, fecha: fechaEvento, fuente: FUENTE.WSS_DEMO,
            persistencia: "solo_estado", http: null, demo: { fin: true },
          });
        }
        break;
      case "estado_actual": {
        if (!evento.comando) break;
        const fecha = fechaServidor(texto(d.fecha_actualizacion, 40)) ?? fechaEvento;
        const t = fecha?.getTime() ?? 0;
        if (t < Math.floor(this.#version / 1000) * 1000) break;
        this.#poner({ comando: evento.comando, codigo: evento.codigo, fecha, fuente: FUENTE.WSS_ESTADO,
          persistencia: "estado", http: null, demo: null }, t);
        break;
      }
      case "demo_inicio":
        this.demo = { enEjecucion: true, nombre: texto(d.nombre, 80), fin: null };
        this.emit("demo", this.demo);
        break;
      case "demo_fin":
      case "demo_cancelada":
      case "demo_error":
        this.demo = { ...this.demo, enEjecucion: false, fin: evento.tipo };
        this.emit("demo", this.demo);
        break;
      default:
        break;
    }
  }

  /** Esta pestaña envió un POST (Control): sirve para mostrar "Solicitado / Aceptado HTTP". */
  registrarEnvioLocal(codigo, estado) {
    if (!Number.isInteger(codigo)) return;
    this.#local = { codigo, estado, t: Date.now() };
    if (this.#actual?.fuente === FUENTE.WSS_INDIVIDUAL && this.#actual.codigo === codigo && estado === "aceptado" &&
        this.#actual.http === "solicitado") {
      this.#actual = { ...this.#actual, http: "aceptado" };
      this.emit("cambio", this.#actual);
    }
  }

  /** Marca como persistido el evento mostrado si aparece en el historial confirmado por REST. */
  confirmarConHistorial(registros) {
    const a = this.#actual;
    if (!a || a.fuente !== FUENTE.WSS_INDIVIDUAL || a.persistencia === "historial") return;
    const t = a.fecha?.getTime() ?? 0;
    const encontrado = registros.find((r) => {
      const fr = fechaServidor(r.fecha_hora)?.getTime() ?? 0;
      return r.comando === a.comando && Math.abs(fr - t) <= this.#toleranciaMs;
    });
    if (encontrado) {
      this.#actual = { ...a, persistencia: "historial", idHistorial: encontrado.id_historial };
      this.emit("cambio", this.#actual);
    }
  }

  #origenHttp(codigo) {
    const l = this.#local;
    if (!l || l.codigo !== codigo || Date.now() - l.t > VENTANA_LOCAL_MS) return "otro_cliente";
    return l.estado === "aceptado" ? "aceptado" : "solicitado";
  }

  #mismoMovimiento(comando, codigo) {
    return this.#actual && this.#actual.comando === comando && this.#actual.codigo === codigo;
  }

  #ponerSiNuevo(mov) {
    const t = mov.fecha?.getTime() ?? Date.now();
    if (t < this.#version) return;
    this.#poner(mov, t);
  }

  #poner(mov, t) {
    // Un REST del mismo movimiento no "degrada" una confirmación ya obtenida por historial.
    if (mov.fuente === FUENTE.REST && this.#actual?.persistencia === "historial" &&
        this.#mismoMovimiento(mov.comando, mov.codigo)) {
      return;
    }
    this.#version = t;
    this.#actual = mov;
    this.emit("cambio", mov);
  }
}
