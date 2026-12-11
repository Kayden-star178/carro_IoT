import asyncio

from fastapi import APIRouter, status

from app.core.exceptions import ConflictoNegocio
from app.core.security import Accion, TipoActor
from app.models.comun import respuestas_error
from app.models.estado import (
    ConexionSolicitud,
    EstadoRespuesta,
    EstadoVehiculo,
    MovimientoRespuesta,
    MovimientoSolicitud,
)
from app.routers.dependencias import ContenedorDep, IdVehiculo, acceso, acceso_actor, sp
from app.websocket.eventos import FabricaEventos, TipoEvento

router = APIRouter(prefix="/vehiculos/{id_vehiculo}", tags=["Estado y movimientos"])


async def _vigilar_invitado(c, id_vehiculo: int, codigo: int) -> None:
    """Invitado: un comando MANTENER se detiene solo si no llega otro antes de su duración máxima."""
    capacidades = await asyncio.to_thread(c.acceso.capacidades_invitado, id_vehiculo)
    cap = next((x for x in capacidades if x["codigo"] == codigo), None)
    if cap and cap["tipo"] == "MANTENER" and cap["duracion_max_ms"] > 0:
        c.vigilante.programar_paro(id_vehiculo, cap["duracion_max_ms"])
    elif cap and cap["tipo"] == "PARO":
        c.vigilante.cancelar_paro(id_vehiculo)


@router.get("/estado", response_model=EstadoRespuesta, summary="Último estado del vehículo",
            dependencies=[acceso(Accion.VER)],
            description="`registrado=false` y `estado=null` cuando el vehículo existe pero aún "
                        "no tiene estado. 404 si el vehículo no existe."
                        + sp("sp_obtener_vehiculo", "sp_obtener_estado"),
            responses=respuestas_error(404, 503))
def obtener_estado(id_vehiculo: IdVehiculo, c: ContenedorDep):
    return c.estados.obtener(id_vehiculo, c.ejecutor_demos.en_ejecucion(id_vehiculo))


@router.post("/movimientos", response_model=MovimientoRespuesta,
             status_code=status.HTTP_201_CREATED, summary="Ejecutar un movimiento individual",
             description=(
                 "Ejecuta un comando **existente** del catálogo del vehículo (por `id_comando` o "
                 "por `codigo`).\n\n"
                 "1. Verifica que el vehículo exista y esté activo.\n"
                 "2. Verifica que el comando exista, esté activo y pertenezca a ESE vehículo.\n"
                 "3. En **una sola transacción**: `sp_actualizar_estado` + `sp_registrar_historial`.\n"
                 "4. Tras el COMMIT, publica `movimiento_individual` por WebSocket.\n\n"
                 "`conectado` conserva el valor registrado (no se supone verdadero por recibir "
                 "la petición). Se rechaza con 409 si hay una DEMO en ejecución."
                 + sp("sp_obtener_vehiculo", "sp_obtener_comandos_vehiculo", "sp_obtener_estado",
                      "sp_actualizar_estado", "sp_registrar_historial")
             ),
             responses=respuestas_error(401, 403, 404, 409, 422, 503))
async def ejecutar_movimiento(id_vehiculo: IdVehiculo, solicitud: MovimientoSolicitud,
                              c: ContenedorDep, actor: acceso_actor(Accion.CONTROLAR)):
    # Invitados: solo comandos permitidos por el modelo (VELOCIDAD no) y origen INVITADO.
    solicitud = await asyncio.to_thread(c.acceso.verificar_comando, actor, id_vehiculo, solicitud)
    if c.ejecutor_demos.en_ejecucion(id_vehiculo):
        raise ConflictoNegocio("Hay una DEMO en ejecución; cancélala antes de enviar movimientos.")

    comando, estado = await asyncio.to_thread(c.estados.ejecutar_movimiento, id_vehiculo, solicitud)

    notificados = await c.ws.publicar(id_vehiculo, FabricaEventos.crear(
        TipoEvento.MOVIMIENTO, id_vehiculo, comando=comando.nombre, codigo=comando.codigo,
        id_comando=comando.id_comando, origen=solicitud.origen,
    ))
    if actor is not None and actor.tipo is TipoActor.INVITADO:
        await _vigilar_invitado(c, id_vehiculo, comando.codigo)
    return MovimientoRespuesta(
        mensaje="Movimiento registrado en estado e historial.",
        id_vehiculo=id_vehiculo, comando=comando, origen=solicitud.origen,
        historial_registrado=True, clientes_notificados=notificados, estado=estado,
    )


@router.post("/estado/conexion", response_model=EstadoVehiculo, summary="Actualizar conexión",
             dependencies=[acceso(Accion.CONEXION)],
             description="Marca el vehículo como conectado/desconectado conservando el último "
                         "comando. No genera historial. Publica `conexion_actualizada`."
                         + sp("sp_obtener_vehiculo", "sp_obtener_estado", "sp_actualizar_estado"),
             responses=respuestas_error(401, 403, 404, 422, 503))
async def actualizar_conexion(id_vehiculo: IdVehiculo, datos: ConexionSolicitud, c: ContenedorDep):
    estado = await asyncio.to_thread(c.estados.actualizar_conexion, id_vehiculo, datos.conectado)
    await c.ws.publicar(id_vehiculo, FabricaEventos.crear(
        TipoEvento.CONEXION, id_vehiculo, comando=estado.comando, codigo=estado.codigo,
        conectado=estado.conectado,
    ))
    return estado
