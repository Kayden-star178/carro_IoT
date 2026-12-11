from fastapi import APIRouter, status

from app.core.exceptions import ConflictoNegocio
from app.core.security import Accion
from app.models.comun import MensajeRespuesta, respuestas_error
from app.models.demo import (
    Demo,
    DemoActualizar,
    DemoCrear,
    DemoInicioRespuesta,
    EjecucionDemo,
    MovimientoDemo,
    MovimientoDemoActualizar,
    MovimientoDemoCrear,
)
import asyncio

from app.routers.dependencias import ActorOpcional, ContenedorDep, IdDemo, IdMovimiento, IdVehiculo, acceso, sp

router = APIRouter(prefix="/vehiculos/{id_vehiculo}/demos", tags=["DEMO"])
router_movimientos = APIRouter(prefix="/vehiculos/{id_vehiculo}/demos/{id_demo}/movimientos",
                               tags=["Movimientos DEMO"])


def _sin_demo_activa(c, id_demo: int) -> None:
    if c.ejecutor_demos.demo_en_ejecucion(id_demo):
        raise ConflictoNegocio(f"La DEMO {id_demo} está en ejecución; cancélala primero.")


# ======================= DEMO =======================
@router.get("", response_model=list[Demo], summary="DEMO del vehículo",
            dependencies=[acceso(Accion.DEMO_VER)],
            description="DEMO de fábrica y, para un comprador, también SUS DEMO privadas. `editable` indica si quien consulta puede modificarla."
                        + sp("sp_obtener_vehiculo", "sp_obtener_demos"),
            responses=respuestas_error(404, 503))
def listar_demos(id_vehiculo: IdVehiculo, c: ContenedorDep, actor: ActorOpcional):
    return c.demos.listar(id_vehiculo, actor)


@router.get("/ejecucion", response_model=EjecucionDemo, summary="DEMO en ejecución",
            dependencies=[acceso(Accion.DEMO_VER)],
            description="Indica si hay una DEMO corriendo para el vehículo y en qué movimiento va. "
                        "Información en memoria del servidor (no consulta RDS).")
def ejecucion_actual(id_vehiculo: IdVehiculo, c: ContenedorDep):
    return c.ejecutor_demos.info(id_vehiculo)


@router.post("", response_model=Demo, status_code=status.HTTP_201_CREATED, summary="Crear DEMO",
             dependencies=[acceso(Accion.DEMO_EDITAR)],
             description="Administrador: DEMO de fábrica. Comprador: DEMO **privada** en su unidad (máximo 20). Agrega sus pasos con *Movimientos DEMO*."
                         + sp("sp_obtener_vehiculo", "sp_crear_demo", "sp_obtener_demos"),
             responses=respuestas_error(401, 403, 404, 422, 503))
def crear_demo(id_vehiculo: IdVehiculo, datos: DemoCrear, c: ContenedorDep, actor: ActorOpcional):
    return c.demos.crear(id_vehiculo, datos, actor)


@router.post("/cancelar", response_model=EjecucionDemo, summary="Cancelar la DEMO en ejecución",
             dependencies=[acceso(Accion.DEMO_EJECUTAR)],
             description="Detiene de inmediato la emisión de movimientos. Por WebSocket se publican "
                         "`demo_cancelada` y `detener`. 409 si no hay DEMO en ejecución. "
                         "Si existe un comando DETENER en el catálogo, queda como último estado."
                         + sp("sp_obtener_comandos_vehiculo", "sp_actualizar_estado"),
             responses=respuestas_error(401, 403, 409))
async def cancelar_demo(id_vehiculo: IdVehiculo, c: ContenedorDep):
    return await c.ejecutor_demos.cancelar(id_vehiculo)


@router.post("/{id_demo}/iniciar", response_model=DemoInicioRespuesta,
             status_code=status.HTTP_202_ACCEPTED, summary="Iniciar DEMO por WebSocket",
             dependencies=[acceso(Accion.DEMO_EJECUTAR)],
             description=(
                 "Valida que la DEMO exista, esté activa y pertenezca al vehículo; lee sus N "
                 "movimientos con `sp_obtener_movimientos_demo` y los emite en segundo plano por "
                 "WebSocket respetando `orden`, `duracion_ms` y `pausa_ms`.\n\n"
                 "Responde **202** de inmediato. Eventos: `demo_inicio` → N × `demo_movimiento` → "
                 "`demo_fin` (o `demo_cancelada` / `demo_error`) → `detener`.\n\n"
                 "Cada movimiento actualiza `estado_vehiculo` con `sp_actualizar_estado`. "
                 "**Nunca** se llama a `sp_registrar_historial`. 409 si ya hay una DEMO en curso."
                 + sp("sp_obtener_vehiculo", "sp_obtener_demos", "sp_obtener_movimientos_demo",
                      "sp_obtener_comandos_vehiculo", "sp_obtener_estado", "sp_actualizar_estado")
             ),
             responses=respuestas_error(401, 403, 404, 409, 422, 503))
async def iniciar_demo(id_vehiculo: IdVehiculo, id_demo: IdDemo, c: ContenedorDep, actor: ActorOpcional):
    await asyncio.to_thread(c.demos.autorizar, actor, id_vehiculo, id_demo)   # privada: solo su dueño
    demo, movimientos = await c.ejecutor_demos.iniciar(id_vehiculo, id_demo)
    return DemoInicioRespuesta(
        mensaje="DEMO iniciada; conéctate al WebSocket para recibir los movimientos.",
        id_vehiculo=id_vehiculo, id_demo=demo.id_demo, nombre=demo.nombre,
        total_movimientos=len(movimientos),
        duracion_estimada_ms=sum(m.duracion_ms + m.pausa_ms for m in movimientos),
        websocket=c.url_websocket(id_vehiculo),
    )


@router.post("/{id_demo}/actualizar", response_model=Demo, summary="Actualizar DEMO",
             dependencies=[acceso(Accion.DEMO_EDITAR)],
             description="Modifica solo los campos enviados." + sp("sp_obtener_demos", "sp_actualizar_demo"),
             responses=respuestas_error(401, 403, 404, 409, 422, 503))
def actualizar_demo(id_vehiculo: IdVehiculo, id_demo: IdDemo, cambios: DemoActualizar,
                    c: ContenedorDep, actor: ActorOpcional):
    _sin_demo_activa(c, id_demo)
    return c.demos.actualizar(id_vehiculo, id_demo, cambios, actor)


@router.post("/{id_demo}/eliminar", response_model=MensajeRespuesta, summary="Eliminar DEMO",
             dependencies=[acceso(Accion.DEMO_EDITAR)],
             description="DEMO privada: su dueño la da de baja (lógica). DEMO de fábrica: solo un Administrador."
                         + sp("sp_obtener_demos", "sp_eliminar_demo"),
             responses=respuestas_error(401, 403, 404, 409, 503))
def eliminar_demo(id_vehiculo: IdVehiculo, id_demo: IdDemo, c: ContenedorDep, actor: ActorOpcional):
    _sin_demo_activa(c, id_demo)
    c.demos.eliminar(id_vehiculo, id_demo, actor)
    return MensajeRespuesta(mensaje=f"DEMO {id_demo} eliminada.")


# ================== MOVIMIENTOS DEMO ==================
@router_movimientos.get("", response_model=list[MovimientoDemo],
                        summary="Movimientos ordenados de la DEMO",
                        dependencies=[acceso(Accion.DEMO_VER)],
                        description="Ordenados por `orden`." + sp("sp_obtener_demos", "sp_obtener_movimientos_demo"),
                        responses=respuestas_error(404, 503))
def listar_movimientos(id_vehiculo: IdVehiculo, id_demo: IdDemo, c: ContenedorDep, actor: ActorOpcional):
    return c.demos.listar_movimientos(id_vehiculo, id_demo, actor)


@router_movimientos.post("", response_model=MovimientoDemo, status_code=status.HTTP_201_CREATED,
                         summary="Agregar movimiento a la DEMO",
                         dependencies=[acceso(Accion.DEMO_EDITAR)],
                         description="El comando debe pertenecer al mismo vehículo (422). `orden` "
                                     "es único dentro de la DEMO (409)."
                                     + sp("sp_obtener_demos", "sp_obtener_comandos_vehiculo",
                                          "sp_agregar_movimiento_demo", "sp_obtener_movimientos_demo"),
                         responses=respuestas_error(401, 403, 404, 409, 422, 503))
def agregar_movimiento(id_vehiculo: IdVehiculo, id_demo: IdDemo, datos: MovimientoDemoCrear,
                       c: ContenedorDep, actor: ActorOpcional):
    _sin_demo_activa(c, id_demo)
    return c.demos.agregar_movimiento(id_vehiculo, id_demo, datos, actor)


@router_movimientos.post("/{id_movimiento}/actualizar", response_model=MovimientoDemo,
                         summary="Actualizar movimiento de la DEMO",
                         dependencies=[acceso(Accion.DEMO_EDITAR)],
                         description="Modifica solo los campos enviados."
                                     + sp("sp_obtener_movimientos_demo", "sp_actualizar_movimiento_demo"),
                         responses=respuestas_error(401, 403, 404, 409, 422, 503))
def actualizar_movimiento(id_vehiculo: IdVehiculo, id_demo: IdDemo, id_movimiento: IdMovimiento,
                          cambios: MovimientoDemoActualizar, c: ContenedorDep, actor: ActorOpcional):
    _sin_demo_activa(c, id_demo)
    return c.demos.actualizar_movimiento(id_vehiculo, id_demo, id_movimiento, cambios, actor)


@router_movimientos.post("/{id_movimiento}/eliminar", response_model=MensajeRespuesta,
                         summary="Eliminar movimiento de la DEMO",
                         dependencies=[acceso(Accion.DEMO_EDITAR)],
                         description="Solo quien puede editar la DEMO (dueño de la privada o Administrador en las de fábrica)."
                                     + sp("sp_obtener_movimientos_demo", "sp_eliminar_movimiento_demo"),
                         responses=respuestas_error(401, 403, 404, 409, 503))
def eliminar_movimiento(id_vehiculo: IdVehiculo, id_demo: IdDemo, id_movimiento: IdMovimiento,
                        c: ContenedorDep, actor: ActorOpcional):
    _sin_demo_activa(c, id_demo)
    c.demos.eliminar_movimiento(id_vehiculo, id_demo, id_movimiento, actor)
    return MensajeRespuesta(mensaje=f"Movimiento {id_movimiento} eliminado de la DEMO {id_demo}.")
