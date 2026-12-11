from datetime import datetime

from pydantic import Field, model_validator

from app.models.comun import ModeloBase, ModeloSalida


class VehiculoCrear(ModeloBase):
    nombre: str = Field(min_length=1, max_length=80, examples=["Carrito IoT"])
    modelo: str | None = Field(default=None, max_length=80, examples=["RC 4x4"])
    descripcion: str | None = Field(default=None, max_length=255)
    microcontrolador: str | None = Field(default=None, max_length=50, examples=["ESP8266"])


class VehiculoActualizar(ModeloBase):
    """Solo se modifican los campos enviados; el resto conserva su valor."""

    nombre: str | None = Field(default=None, min_length=1, max_length=80)
    modelo: str | None = Field(default=None, max_length=80)
    descripcion: str | None = Field(default=None, max_length=255)
    microcontrolador: str | None = Field(default=None, max_length=50)
    activo: bool | None = None

    @model_validator(mode="after")
    def al_menos_un_campo(self):
        if not self.model_fields_set:
            raise ValueError("Envía al menos un campo para actualizar.")
        return self


class Vehiculo(ModeloSalida):
    id_vehiculo: int
    nombre: str
    modelo: str | None = None
    descripcion: str | None = None
    microcontrolador: str | None = None
    fecha_registro: datetime | None = None
    activo: bool
