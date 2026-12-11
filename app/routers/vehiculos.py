import asyncio

from fastapi import APIRouter, status
from pydantic import BaseModel

from app.core.exceptions import ConflictoNegocio, NoAutenticado, Prohibido
from app.core.security import Accion, TipoActor
from app.models.comando import Comando
from app.models.comun import MensajeRespuesta, respuestas_error
from app.models.demo import Demo
from app.models.estado import EstadoVehiculo
from app.models.vehiculo import Vehiculo, VehiculoActualizar, VehiculoCrear
from app.routers.dependencias import ActorDep, ActorOpcional, ContenedorDep, IdVehiculo, acceso, acceso_actor, sp

router = APIRouter(prefix="/vehiculos", tags=["Vehículos"])


class VehiculoResumen(BaseModel):
    vehiculo: Vehiculo
    comandos: list[Comando]
    estado: EstadoVehiculo | None
    demos: list[Demo]


@router.get("", response_model=list[Vehiculo], summary="Listar vehículos",
            description="Administrador: todos. Usuario: solo sus unidades asignadas. "
                        "Las unidades dadas de baja no aparecen."
                        + sp("sp_obtener_vehiculos", "sp_listar_unidades_usuario"),
            responses=respuestas_error(401, 403, 503))
def listar_vehiculos(c: ContenedorDep, actor: ActorOpcional):
    if actor is None and not c.config.modo_legado:
        raise NoAutenticado("Inicia sesión para ver vehículos.")
    if actor is not None and actor.tipo in (TipoActor.INVITADO, TipoActor.DISPOSITIVO):
        raise Prohibido("Tu sesión no permite listar vehículos.")
    vehiculos = c.vehiculos.listar()
    if actor is not None and actor.tipo is TipoActor.USUARIO:
        propias = {u["id_vehiculo"] for u in c.admin.mis_unidades(actor)}
        return [v for v in vehiculos if v.id_vehiculo in propias]
    vigentes = {u["id_vehiculo"] for u in c.admin.listar_unidades(None, None, None, None, 1000, 0)[1]}
    return [v for v in vehiculos if v.id_vehiculo in vigentes]


@router.get("/{id_vehiculo}", response_model=Vehiculo, summary="Consultar un vehículo",
            dependencies=[acceso(Accion.FICHA)],
            description="Devuelve un vehículo por su identificador." + sp("sp_obtener_vehiculo"),
            responses=respuestas_error(404, 503))
def obtener_vehiculo(id_vehiculo: IdVehiculo, c: ContenedorDep):
    return c.vehiculos.obtener(id_vehiculo)


@router.get("/{id_vehiculo}/resumen", response_model=VehiculoResumen,
            summary="Vehículo con comandos, último estado y DEMO",
            dependencies=[acceso(Accion.DEMO_VER)],
            description="Reúne en una sola respuesta el catálogo de comandos, el último estado "
                        "y las DEMO del vehículo. `estado` es null si aún no tiene estado."
                        + sp("sp_obtener_vehiculo", "sp_obtener_comandos_vehiculo",
                             "sp_obtener_estado", "sp_obtener_demos"),
            responses=respuestas_error(404, 503))
def resumen_vehiculo(id_vehiculo: IdVehiculo, c: ContenedorDep):
    return c.vehiculos.resumen(id_vehiculo)


@router.post("", response_model=Vehiculo, status_code=status.HTTP_201_CREATED,
             summary="Crear vehículo (sin modelo comercial)",
             description="Ruta de la práctica 2.5. Para unidades vendibles usa "
                         "`POST /admin/unidades` (copia las capacidades del modelo)."
                         + sp("sp_crear_vehiculo"),
             responses=respuestas_error(401, 403, 422, 503))
def crear_vehiculo(datos: VehiculoCrear, c: ContenedorDep, actor: ActorDep):
    if not (actor.es_admin or actor.es_legado):
        raise Prohibido("Solo un Administrador puede registrar vehículos.")
    vehiculo = c.vehiculos.crear(datos)
    c.auditoria.registrar(actor, "CREAR_VEHICULO", "unidad", vehiculo.id_vehiculo)
    return vehiculo


@router.post("/{id_vehiculo}/actualizar", response_model=Vehiculo, summary="Actualizar vehículo",
             dependencies=[acceso(Accion.ADMINISTRAR)],
             description="Modifica solo los campos enviados; el resto conserva su valor."
                         + sp("sp_obtener_vehiculo", "sp_actualizar_vehiculo"),
             responses=respuestas_error(401, 403, 404, 422, 503))
def actualizar_vehiculo(id_vehiculo: IdVehiculo, cambios: VehiculoActualizar, c: ContenedorDep):
    return c.vehiculos.actualizar(id_vehiculo, cambios)


@router.post("/{id_vehiculo}/eliminar", response_model=MensajeRespuesta,
             summary="Dar de baja un vehículo (baja lógica)",
             description="**Solo Administrador.** Ya NO borra en cascada: marca la unidad como dada "
                         "de baja (INACTIVO), cierra su asignación, soporte e invitados, y "
                         "**conserva** historial, estado, comandos y DEMO. Deja la unidad en DETENER "
                         "y desconecta a sus clientes WebSocket. 409 si tiene una DEMO en ejecución."
                         + sp("sp_obtener_unidad", "sp_baja_unidad"),
             responses=respuestas_error(401, 403, 404, 409, 503))
async def eliminar_vehiculo(id_vehiculo: IdVehiculo, c: ContenedorDep,
                            actor: acceso_actor(Accion.ELIMINAR)):
    if c.ejecutor_demos.en_ejecucion(id_vehiculo):
        raise ConflictoNegocio("No se puede dar de baja un vehículo con una DEMO en ejecución.")
    await asyncio.to_thread(c.admin.baja_unidad, actor, id_vehiculo)
    await c.vigilante.detener_unidad(id_vehiculo, "baja_de_unidad")
    await c.vigilante.revalidar_conexiones(id_vehiculo)
    return MensajeRespuesta(mensaje=f"Vehículo {id_vehiculo} dado de baja; su historial se conserva.")
