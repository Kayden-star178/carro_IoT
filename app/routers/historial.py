from fastapi import APIRouter

from app.core.security import Accion

from app.models.comun import respuestas_error
from app.models.historial import HistorialRespuesta
from app.routers.dependencias import ContenedorDep, IdVehiculo, acceso, sp

router = APIRouter(prefix="/vehiculos/{id_vehiculo}", tags=["Historial"])


@router.get("/historial", response_model=HistorialRespuesta,
            summary="Últimos 10 movimientos individuales", dependencies=[acceso(Accion.VER)],
            description="Devuelve COMO MÁXIMO los 10 movimientos individuales más recientes, "
                        "del más reciente al más antiguo. Si hay menos, devuelve solo los "
                        "disponibles. Los movimientos de DEMO nunca aparecen aquí porque no se "
                        "registran en `historial_comandos`. El historial completo se conserva en RDS."
                        + sp("sp_obtener_vehiculo", "sp_obtener_historial"),
            responses=respuestas_error(404, 503))
def obtener_historial(id_vehiculo: IdVehiculo, c: ContenedorDep):
    return c.historial.ultimos(id_vehiculo)
