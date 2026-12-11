// Catálogo de comandos leído de la API (GET /vehiculos/{id}/comandos).
// El joystick solo usa los comandos que existan y estén activos en ese catálogo.

export const NOMBRE_DETENER = "DETENER";

// Dirección del joystick -> nombre del comando en el catálogo del vehículo.
export const DIRECCIONES_JOYSTICK = Object.freeze({
  arriba: "ADELANTE",
  abajo: "ATRAS",
  izquierda: "GIRAR_IZQUIERDA",
  derecha: "GIRAR_DERECHA",
});

// Funciones de un solo botón en el control (encender/apagar). Se muestran como interruptor:
// primera pulsación enciende, la siguiente apaga.
export const INTERRUPTORES = Object.freeze([
  { clave: "luz", etiqueta: "Luz", icono: "lightbulb-fill", iconoApagado: "lightbulb", encender: "LUZ", apagar: "LUZ" },
  { clave: "sonido", etiqueta: "Sonido", icono: "volume-up-fill", iconoApagado: "volume-mute", encender: "ACTIVAR_SONIDO", apagar: "DESACTIVAR_SONIDO" },
]);

const ICONOS = {
  ADELANTE: "arrow-up-circle",
  ATRAS: "arrow-down-circle",
  GIRAR_IZQUIERDA: "arrow-counterclockwise",
  GIRAR_DERECHA: "arrow-clockwise",
  SUBIR_BRAZO: "chevron-double-up",
  BAJAR_BRAZO: "chevron-double-down",
  LUZ: "lightbulb",
  ACTIVAR_SONIDO: "volume-up",
  DESACTIVAR_SONIDO: "volume-mute",
  GIRAR_CABINA_IZQUIERDA: "arrow-left-circle",
  GIRAR_CABINA_DERECHA: "arrow-right-circle",
  VELOCIDAD: "speedometer2",
  DETENER: "stop-circle",
};

export class Catalogo {
  #comandos;

  /** @param {Array<{id_comando:number, nombre:string, codigo:number, descripcion:string|null, activo:boolean}>} comandos */
  constructor(comandos = []) {
    this.#comandos = comandos.filter((c) => c.activo);
  }

  get vacio() {
    return this.#comandos.length === 0;
  }

  porNombre(nombre) {
    return this.#comandos.find((c) => c.nombre === nombre) ?? null;
  }

  porCodigo(codigo) {
    return this.#comandos.find((c) => c.codigo === codigo) ?? null;
  }

  esValido(codigo) {
    return Number.isInteger(codigo) && this.porCodigo(codigo) !== null;
  }

  get detener() {
    return this.porNombre(NOMBRE_DETENER);
  }

  paraDireccion(direccion) {
    const nombre = DIRECCIONES_JOYSTICK[direccion];
    return nombre ? this.porNombre(nombre) : null;
  }

  direccionesDisponibles() {
    return Object.keys(DIRECCIONES_JOYSTICK).filter((d) => this.paraDireccion(d) !== null);
  }

  /** Interruptores disponibles (luz, sonido) con sus comandos reales del catálogo. */
  interruptores() {
    return INTERRUPTORES
      .map((i) => ({ ...i, cmdEncender: this.porNombre(i.encender), cmdApagar: this.porNombre(i.apagar) }))
      .filter((i) => i.cmdEncender && i.cmdApagar);
  }

  /** Interruptor al que pertenece un nombre de comando, o null. */
  interruptorDe(nombre) {
    return this.interruptores().find((i) => i.encender === nombre || i.apagar === nombre) ?? null;
  }

  /** Botones de pulsación simple: todo el catálogo salvo joystick, DETENER e interruptores. */
  secundarios() {
    const excluidos = new Set([...Object.values(DIRECCIONES_JOYSTICK), NOMBRE_DETENER]);
    for (const i of this.interruptores()) {
      excluidos.add(i.encender);
      excluidos.add(i.apagar);
    }
    return this.#comandos.filter((c) => !excluidos.has(c.nombre));
  }

  static icono(nombre) {
    return ICONOS[nombre] ?? "joystick";
  }

  static etiqueta(nombre) {
    const t = nombre.replaceAll("_", " ").toLowerCase();
    return t.charAt(0).toUpperCase() + t.slice(1);
  }
}
