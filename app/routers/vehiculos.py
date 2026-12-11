from fastapi import APIRouter, Depends, status
from pydantic import BaseModel

from app.core.exceptions import ConflictoNegocio
from app.core.security import requiere_admin, requiere_operador
from app.models.comando import Comando
from app.models.comun import MensajeRespuesta, respuestas_error
from app.models.demo import Demo
from app.models.estado import EstadoVehiculo
from app.models.vehiculo import Vehiculo, VehiculoActualizar, VehiculoCrear
from app.routers.dependencias import ContenedorDep, IdVehiculo, sp

router = APIRouter(prefix="/vehiculos", tags=["Vehículos"])


class VehiculoResumen(BaseModel):
    vehiculo: Vehiculo
    comandos: list[Comando]
    estado: EstadoVehiculo | None
    demos: list[Demo]


@router.get("", response_model=list[Vehiculo], summary="Listar vehículos",
            description="Devuelve todos los vehículos registrados." + sp("sp_obtener_vehiculos"),
            responses=respuestas_error(503))
def listar_vehiculos(c: ContenedorDep):
    return c.vehiculos.listar()


@router.get("/{id_vehiculo}", response_model=Vehiculo, summary="Consultar un vehículo",
            description="Devuelve un vehículo por su identificador." + sp("sp_obtener_vehiculo"),
            responses=respuestas_error(404, 503))
def obtener_vehiculo(id_vehiculo: IdVehiculo, c: ContenedorDep):
    return c.vehiculos.obtener(id_vehiculo)


@router.get("/{id_vehiculo}/resumen", response_model=VehiculoResumen,
            summary="Vehículo con comandos, último estado y DEMO",
            description="Reúne en una sola respuesta el catálogo de comandos, el último estado "
                        "y las DEMO del vehículo. `estado` es null si aún no tiene estado."
                        + sp("sp_obtener_vehiculo", "sp_obtener_comandos_vehiculo",
                             "sp_obtener_estado", "sp_obtener_demos"),
            responses=respuestas_error(404, 503))
def resumen_vehiculo(id_vehiculo: IdVehiculo, c: ContenedorDep):
    return c.vehiculos.resumen(id_vehiculo)


@router.post("", response_model=Vehiculo, status_code=status.HTTP_201_CREATED,
             summary="Crear vehículo", dependencies=[Depends(requiere_operador)],
             description="Registra un vehículo nuevo (activo por defecto)." + sp("sp_crear_vehiculo"),
             responses=respuestas_error(401, 403, 422, 503))
def crear_vehiculo(datos: VehiculoCrear, c: ContenedorDep):
    return c.vehiculos.crear(datos)


@router.post("/{id_vehiculo}/actualizar", response_model=Vehiculo, summary="Actualizar vehículo",
             dependencies=[Depends(requiere_operador)],
             description="Modifica solo los campos enviados; el resto conserva su valor."
                         + sp("sp_obtener_vehiculo", "sp_actualizar_vehiculo"),
             responses=respuestas_error(401, 403, 404, 422, 503))
def actualizar_vehiculo(id_vehiculo: IdVehiculo, cambios: VehiculoActualizar, c: ContenedorDep):
    return c.vehiculos.actualizar(id_vehiculo, cambios)


@router.post("/{id_vehiculo}/eliminar", response_model=MensajeRespuesta, summary="Eliminar vehículo",
             dependencies=[Depends(requiere_admin)],
             description="**Requiere clave de administrador.** Borra el vehículo y, en cascada, "
                         "sus comandos, estado, historial y DEMO. Se rechaza (409) si tiene una "
                         "DEMO en ejecución." + sp("sp_obtener_vehiculo", "sp_eliminar_vehiculo"),
             responses=respuestas_error(401, 403, 404, 409, 503))
def eliminar_vehiculo(id_vehiculo: IdVehiculo, c: ContenedorDep):
    if c.ejecutor_demos.en_ejecucion(id_vehiculo):
        raise ConflictoNegocio("No se puede eliminar un vehículo con una DEMO en ejecución.")
    c.vehiculos.eliminar(id_vehiculo)
    return MensajeRespuesta(mensaje=f"Vehículo {id_vehiculo} eliminado.")
