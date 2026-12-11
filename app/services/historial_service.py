from app.core.database import BaseDatos
from app.models.historial import HistorialRespuesta, RegistroHistorial
from app.repositories.historial_repository import HistorialRepository
from app.services.validador import ValidadorRelaciones


class HistorialService:
    def __init__(self, db: BaseDatos, validador: ValidadorRelaciones,
                 historial: HistorialRepository, limite: int = 10):
        self._db = db
        self._validar = validador
        self._historial = historial
        self._limite = limite

    def ultimos(self, id_vehiculo: int) -> HistorialRespuesta:
        """Como máximo los `limite` movimientos individuales más recientes.

        sp_obtener_historial ya los ordena por fecha_hora DESC, id_historial DESC;
        el límite se aplica aquí sin borrar nada de RDS.
        """
        with self._db.sesion() as s:
            self._validar.vehiculo(s, id_vehiculo)
            filas = self._historial.listar(s, id_vehiculo)
        recientes = [RegistroHistorial.model_validate(f) for f in filas[: self._limite]]
        return HistorialRespuesta(
            id_vehiculo=id_vehiculo,
            limite=self._limite,
            total_devuelto=len(recientes),
            movimientos=recientes,
        )
