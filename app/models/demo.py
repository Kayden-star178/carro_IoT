from datetime import datetime

from pydantic import Field, model_validator

from app.models.comun import ModeloBase, ModeloSalida

MAX_DURACION_MS = 60_000
MAX_PAUSA_MS = 60_000


class DemoCrear(ModeloBase):
    nombre: str = Field(min_length=1, max_length=80, examples=["Demo básica"])
    descripcion: str | None = Field(default=None, max_length=255)


class DemoActualizar(ModeloBase):
    nombre: str | None = Field(default=None, min_length=1, max_length=80)
    descripcion: str | None = Field(default=None, max_length=255)
    activo: bool | None = None

    @model_validator(mode="after")
    def al_menos_un_campo(self):
        if not self.model_fields_set:
            raise ValueError("Envía al menos un campo para actualizar.")
        return self


class Demo(ModeloSalida):
    id_demo: int
    id_vehiculo: int
    nombre: str
    descripcion: str | None = None
    activo: bool
    tipo: str = Field(default="FABRICA", description="FABRICA o PRIVADA (de un comprador).")
    id_propietario: int | None = None
    editable: bool = Field(default=False, description="Si quien consulta puede editarla.")


class MovimientoDemoCrear(ModeloBase):
    id_comando: int = Field(gt=0, examples=[1])
    orden: int = Field(ge=1, le=1000, examples=[1])
    duracion_ms: int = Field(ge=1, le=MAX_DURACION_MS, examples=[1000])
    pausa_ms: int = Field(default=0, ge=0, le=MAX_PAUSA_MS, examples=[250])


class MovimientoDemoActualizar(ModeloBase):
    id_comando: int | None = Field(default=None, gt=0)
    orden: int | None = Field(default=None, ge=1, le=1000)
    duracion_ms: int | None = Field(default=None, ge=1, le=MAX_DURACION_MS)
    pausa_ms: int | None = Field(default=None, ge=0, le=MAX_PAUSA_MS)

    @model_validator(mode="after")
    def al_menos_un_campo(self):
        if not self.model_fields_set:
            raise ValueError("Envía al menos un campo para actualizar.")
        return self


class MovimientoDemo(ModeloSalida):
    """Fila devuelta por sp_obtener_movimientos_demo."""

    id_demo_movimiento: int
    orden: int
    id_comando: int
    comando: str
    codigo: int
    duracion_ms: int
    pausa_ms: int


class DemoInicioRespuesta(ModeloSalida):
    mensaje: str
    id_vehiculo: int
    id_demo: int
    nombre: str
    total_movimientos: int
    duracion_estimada_ms: int
    websocket: str = Field(description="URL donde se reciben los eventos de la DEMO.")


class EjecucionDemo(ModeloSalida):
    en_ejecucion: bool
    id_vehiculo: int
    id_demo: int | None = None
    nombre: str | None = None
    movimiento_actual: int | None = None
    total_movimientos: int | None = None
    iniciada: datetime | None = None
