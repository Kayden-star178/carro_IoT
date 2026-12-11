from pydantic import BaseModel, ConfigDict, Field


class ModeloBase(BaseModel):
    """Recorta espacios en cadenas y rechaza campos no declarados."""

    model_config = ConfigDict(str_strip_whitespace=True, extra="forbid")


class ModeloSalida(BaseModel):
    model_config = ConfigDict(from_attributes=True)


class MensajeRespuesta(ModeloSalida):
    mensaje: str = Field(examples=["Operación realizada correctamente."])


class ErrorRespuesta(ModeloSalida):
    error: str = Field(examples=["no_encontrado"])
    mensaje: str = Field(examples=["El vehículo 99 no existe."])
    status: int = Field(examples=[404])


def respuestas_error(*codigos: int) -> dict[int, dict]:
    """Bloque `responses` para Swagger con el modelo de error común."""
    descripciones = {
        400: "Solicitud inválida",
        401: "Falta X-API-Key",
        403: "API key inválida o sin permiso suficiente",
        404: "Recurso inexistente",
        409: "Conflicto con el estado actual o con datos relacionados",
        422: "Datos inválidos o regla de negocio incumplida",
        503: "Amazon RDS no disponible",
    }
    return {c: {"model": ErrorRespuesta, "description": descripciones[c]} for c in codigos}
