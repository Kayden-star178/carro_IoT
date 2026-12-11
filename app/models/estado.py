from datetime import datetime

from pydantic import Field, field_validator, model_validator

from app.models.comando import Comando
from app.models.comun import ModeloBase, ModeloSalida


class EstadoVehiculo(ModeloSalida):
    """Fila devuelta por sp_obtener_estado."""

    id_vehiculo: int
    vehiculo: str
    id_comando: int | None = None
    comando: str | None = None
    codigo: int | None = None
    conectado: bool
    fecha_actualizacion: datetime | None = None


class EstadoRespuesta(ModeloSalida):
    id_vehiculo: int
    registrado: bool = Field(description="False si el vehículo existe pero aún no tiene estado.")
    demo_en_ejecucion: bool
    estado: EstadoVehiculo | None = None


class MovimientoSolicitud(ModeloBase):
    """Ejecuta un comando existente del catálogo del vehículo (no crea comandos)."""

    id_comando: int | None = Field(default=None, gt=0, examples=[1])
    codigo: int | None = Field(default=None, ge=0, le=65535)
    origen: str = Field(
        default="API",
        min_length=2,
        max_length=30,
        pattern=r"^[A-Z][A-Z0-9_]+$",
        description="Quién originó el movimiento: API, WEB, APP, MANUAL… (DEMO no se permite).",
        examples=["THUNDER_CLIENT"],
    )

    @field_validator("origen", mode="before")
    @classmethod
    def normalizar_origen(cls, valor):
        return valor.strip().upper() if isinstance(valor, str) else valor

    @model_validator(mode="after")
    def validar(self):
        if (self.id_comando is None) == (self.codigo is None):
            raise ValueError("Envía exactamente uno de: id_comando o codigo.")
        if self.origen == "DEMO":
            raise ValueError("El origen DEMO está reservado; las DEMO no generan historial.")
        return self


class MovimientoRespuesta(ModeloSalida):
    mensaje: str
    id_vehiculo: int
    comando: Comando
    origen: str
    historial_registrado: bool
    clientes_notificados: int
    estado: EstadoVehiculo


class ConexionSolicitud(ModeloBase):
    conectado: bool = Field(description="Estado de conexión informado por el dispositivo o el operador.")
