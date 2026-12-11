"""Excepciones de negocio que se traducen a códigos HTTP en app/main.py."""


class ErrorAplicacion(Exception):
    status_code = 500
    codigo = "error_interno"

    def __init__(self, mensaje: str):
        super().__init__(mensaje)
        self.mensaje = mensaje


class SolicitudInvalida(ErrorAplicacion):
    status_code = 400
    codigo = "solicitud_invalida"


class RecursoNoEncontrado(ErrorAplicacion):
    status_code = 404
    codigo = "no_encontrado"


class ConflictoNegocio(ErrorAplicacion):
    status_code = 409
    codigo = "conflicto"


class ReglaNegocioInvalida(ErrorAplicacion):
    status_code = 422
    codigo = "regla_de_negocio"


class ServicioNoDisponible(ErrorAplicacion):
    status_code = 503
    codigo = "servicio_no_disponible"


class NoAutenticado(ErrorAplicacion):
    status_code = 401
    codigo = "no_autenticado"


class Prohibido(ErrorAplicacion):
    status_code = 403
    codigo = "prohibido"


class DemasiadosIntentos(ErrorAplicacion):
    status_code = 429
    codigo = "demasiados_intentos"
