from pydantic import Field, model_validator

from app.models.comun import ModeloBase, ModeloSalida


class ComandoCrear(ModeloBase):
    nombre: str = Field(min_length=1, max_length=60, examples=["AVANZAR"])
    codigo: int = Field(ge=0, le=65535, examples=[1])
    descripcion: str | None = Field(default=None, max_length=255)


class ComandoActualizar(ModeloBase):
    nombre: str | None = Field(default=None, min_length=1, max_length=60)
    codigo: int | None = Field(default=None, ge=0, le=65535)
    descripcion: str | None = Field(default=None, max_length=255)
    activo: bool | None = None

    @model_validator(mode="after")
    def al_menos_un_campo(self):
        if not self.model_fields_set:
            raise ValueError("Envía al menos un campo para actualizar.")
        return self


class Comando(ModeloSalida):
    id_comando: int
    id_vehiculo: int
    nombre: str
    codigo: int
    descripcion: str | None = None
    activo: bool
