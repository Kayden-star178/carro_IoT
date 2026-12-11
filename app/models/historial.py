from datetime import datetime

from pydantic import Field

from app.models.comun import ModeloSalida


class RegistroHistorial(ModeloSalida):
    id_historial: int
    id_vehiculo: int
    comando: str | None = None
    codigo: int | None = None
    fecha_hora: datetime | None = None
    origen: str


class HistorialRespuesta(ModeloSalida):
    id_vehiculo: int
    limite: int = Field(examples=[10])
    total_devuelto: int
    movimientos: list[RegistroHistorial] = Field(
        description="Movimientos individuales, del más reciente al más antiguo."
    )
