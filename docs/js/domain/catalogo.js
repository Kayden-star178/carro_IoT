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

  /** Comandos para los botones secundarios: todo el catálogo salvo joystick y DETENER. */
  secundarios() {
    const excluidos = new Set([...Object.values(DIRECCIONES_JOYSTICK), NOMBRE_DETENER]);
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
