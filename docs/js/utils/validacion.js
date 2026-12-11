// El JSON remoto se trata como no confiable: se copian solo los campos esperados y con su tipo.

const esEntero = (v) => Number.isInteger(v);
const texto = (v, max = 120) => (typeof v === "string" ? v.slice(0, max) : null);
const booleano = (v) => v === true || v === 1;

export function vehiculo(dato) {
  if (!dato || !esEntero(dato.id_vehiculo) || typeof dato.nombre !== "string") return null;
  return {
    id_vehiculo: dato.id_vehiculo,
    nombre: texto(dato.nombre, 80),
    modelo: texto(dato.modelo, 80),
    activo: booleano(dato.activo),
  };
}

export function comando(dato) {
  if (!dato || !esEntero(dato.id_comando) || !esEntero(dato.codigo) || typeof dato.nombre !== "string") return null;
  return {
    id_comando: dato.id_comando,
    nombre: texto(dato.nombre, 60).toUpperCase(),
    codigo: dato.codigo,
    descripcion: texto(dato.descripcion, 255),
    activo: booleano(dato.activo),
  };
}

export function demo(dato) {
  if (!dato || !esEntero(dato.id_demo) || typeof dato.nombre !== "string") return null;
  return {
    id_demo: dato.id_demo,
    nombre: texto(dato.nombre, 80),
    descripcion: texto(dato.descripcion, 255),
    activo: booleano(dato.activo),
    tipo: dato.tipo === "PRIVADA" ? "PRIVADA" : "FABRICA",
    editable: dato.editable === true,
  };
}

/** GET /vehiculos/{id}/demos/{id}/movimientos */
export function pasoDemo(dato) {
  if (!dato || !esEntero(dato.id_demo_movimiento) || !esEntero(dato.id_comando) || !esEntero(dato.orden)) return null;
  return {
    id: dato.id_demo_movimiento,
    orden: dato.orden,
    id_comando: dato.id_comando,
    comando: texto(dato.comando, 60),
    codigo: esEntero(dato.codigo) ? dato.codigo : null,
    duracion_ms: esEntero(dato.duracion_ms) ? dato.duracion_ms : 0,
    pausa_ms: esEntero(dato.pausa_ms) ? dato.pausa_ms : 0,
  };
}

/** GET /vehiculos/{id}/estado -> {id_vehiculo, registrado, demo_en_ejecucion, estado:{...}|null} */
export function estadoVehiculo(dato) {
  if (!dato || typeof dato !== "object" || !esEntero(dato.id_vehiculo)) return null;
  const e = dato.estado && typeof dato.estado === "object" ? dato.estado : null;
  return {
    id_vehiculo: dato.id_vehiculo,
    registrado: dato.registrado === true,
    demo_en_ejecucion: dato.demo_en_ejecucion === true,
    estado: e
      ? {
          comando: texto(e.comando, 60),
          codigo: esEntero(e.codigo) ? e.codigo : null,
          conectado: booleano(e.conectado),
          fecha_actualizacion: texto(e.fecha_actualizacion, 40),
        }
      : null,
  };
}

/** Elemento de GET /vehiculos/{id}/historial -> movimientos[] */
export function registroHistorial(dato) {
  if (!dato || !esEntero(dato.id_historial) || !esEntero(dato.id_vehiculo)) return null;
  return {
    id_historial: dato.id_historial,
    id_vehiculo: dato.id_vehiculo,
    comando: texto(dato.comando, 60),
    codigo: esEntero(dato.codigo) ? dato.codigo : null,
    fecha_hora: texto(dato.fecha_hora, 40),
    origen: texto(dato.origen, 30),
  };
}

export function lista(datos, normalizar) {
  if (!Array.isArray(datos)) return [];
  return datos.map(normalizar).filter(Boolean);
}

/** Eventos WSS: {tipo, id_vehiculo, comando, codigo, marca_temporal, datos} */
export function eventoWs(dato) {
  if (!dato || typeof dato !== "object" || typeof dato.tipo !== "string") return null;
  return {
    tipo: texto(dato.tipo, 40),
    id_vehiculo: esEntero(dato.id_vehiculo) ? dato.id_vehiculo : null,
    comando: texto(dato.comando, 60),
    codigo: esEntero(dato.codigo) ? dato.codigo : null,
    marca_temporal: texto(dato.marca_temporal, 40),
    datos: dato.datos && typeof dato.datos === "object" ? dato.datos : {},
  };
}

export function entero(v, porDefecto = 0) {
  return esEntero(v) ? v : porDefecto;
}

export { texto };
