from fastapi import APIRouter, status

from app.core.security import Accion
from app.models.comando import Comando, ComandoActualizar, ComandoCrear
from app.models.comun import MensajeRespuesta, respuestas_error
from app.routers.dependencias import ContenedorDep, IdComando, IdVehiculo, acceso, sp

router = APIRouter(prefix="/vehiculos/{id_vehiculo}/comandos", tags=["Comandos"])


@router.get("", response_model=list[Comando], summary="Catálogo de comandos del vehículo",
            dependencies=[acceso(Accion.FICHA)],
            description="Lista vacía si el vehículo existe pero no tiene comandos; 404 si no existe."
                        + sp("sp_obtener_vehiculo", "sp_obtener_comandos_vehiculo"),
            responses=respuestas_error(404, 503))
def listar_comandos(id_vehiculo: IdVehiculo, c: ContenedorDep):
    return c.comandos.listar(id_vehiculo)


@router.post("", response_model=Comando, status_code=status.HTTP_201_CREATED,
             summary="Crear comando en el catálogo", dependencies=[acceso(Accion.ADMINISTRAR)],
             description="Agrega un comando NUEVO al catálogo (no lo ejecuta). Nombre y código "
                         "son únicos por vehículo (409 si se repiten)."
                         + sp("sp_obtener_vehiculo", "sp_crear_comando", "sp_obtener_comandos_vehiculo"),
             responses=respuestas_error(401, 403, 404, 409, 422, 503))
def crear_comando(id_vehiculo: IdVehiculo, datos: ComandoCrear, c: ContenedorDep):
    return c.comandos.crear(id_vehiculo, datos)


@router.post("/{id_comando}/actualizar", response_model=Comando, summary="Actualizar comando",
             dependencies=[acceso(Accion.ADMINISTRAR)],
             description="Modifica solo los campos enviados. El comando debe pertenecer al vehículo."
                         + sp("sp_obtener_comandos_vehiculo", "sp_actualizar_comando"),
             responses=respuestas_error(401, 403, 404, 409, 422, 503))
def actualizar_comando(id_vehiculo: IdVehiculo, id_comando: IdComando,
                       cambios: ComandoActualizar, c: ContenedorDep):
    return c.comandos.actualizar(id_vehiculo, id_comando, cambios)


@router.post("/{id_comando}/eliminar", response_model=MensajeRespuesta, summary="Eliminar comando",
             dependencies=[acceso(Accion.ELIMINAR)],
             description="**Requiere clave de administrador.** 409 si el comando forma parte de "
                         "alguna DEMO." + sp("sp_obtener_comandos_vehiculo", "sp_eliminar_comando"),
             responses=respuestas_error(401, 403, 404, 409, 503))
def eliminar_comando(id_vehiculo: IdVehiculo, id_comando: IdComando, c: ContenedorDep):
    c.comandos.eliminar(id_vehiculo, id_comando)
    return MensajeRespuesta(mensaje=f"Comando {id_comando} eliminado del vehículo {id_vehiculo}.")
