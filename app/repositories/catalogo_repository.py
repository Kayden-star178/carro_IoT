from typing import Any

from app.core.database import SesionBD
from app.repositories.usuario_repository import _una


class ModeloRepository:
    """sp_crear_modelo · sp_listar_modelos · sp_obtener_modelo · sp_actualizar_modelo ·
    sp_guardar_capacidad · sp_eliminar_capacidad · sp_obtener_capacidades"""

    def crear(self, s: SesionBD, nombre: str, descripcion: str | None, imagen: str | None) -> int:
        return int(s.llamar("sp_crear_modelo", nombre, descripcion, imagen)[0]["id_modelo"])

    def listar(self, s: SesionBD, solo_activos: bool) -> list[dict[str, Any]]:
        return s.llamar("sp_listar_modelos", solo_activos)

    def obtener(self, s: SesionBD, id_modelo: int) -> dict[str, Any] | None:
        return _una(s.llamar("sp_obtener_modelo", id_modelo))

    def actualizar(self, s: SesionBD, id_modelo: int, nombre: str, descripcion: str | None,
                   imagen: str | None, activo: bool) -> None:
        s.llamar("sp_actualizar_modelo", id_modelo, nombre, descripcion, imagen, activo)

    def guardar_capacidad(self, s: SesionBD, id_modelo: int, codigo: int, nombre: str, tipo: str,
                          duracion_max_ms: int, permitido_invitado: bool) -> None:
        s.llamar("sp_guardar_capacidad", id_modelo, codigo, nombre, tipo, duracion_max_ms,
                 permitido_invitado)

    def eliminar_capacidad(self, s: SesionBD, id_modelo: int, codigo: int) -> None:
        s.llamar("sp_eliminar_capacidad", id_modelo, codigo)

    def capacidades(self, s: SesionBD, id_modelo: int) -> list[dict[str, Any]]:
        return s.llamar("sp_obtener_capacidades", id_modelo)


class UnidadRepository:
    """sp_registrar_unidad · sp_listar_unidades · sp_obtener_unidad · sp_actualizar_unidad ·
    sp_baja_unidad · sp_guardar_clave_dispositivo · sp_obtener_clave_dispositivo ·
    sp_contexto_acceso_unidad"""

    def registrar(self, s: SesionBD, id_modelo: int, numero_serie: str, nombre: str,
                  descripcion: str | None, microcontrolador: str | None, estado: str) -> int:
        filas = s.llamar("sp_registrar_unidad", id_modelo, numero_serie, nombre, descripcion,
                         microcontrolador, estado)
        return int(filas[0]["id_vehiculo"])

    def listar(self, s: SesionBD, estado: str | None, id_modelo: int | None,
               id_propietario: int | None, buscar: str | None, limite: int,
               desplazamiento: int) -> list[dict[str, Any]]:
        return s.llamar("sp_listar_unidades", estado, id_modelo, id_propietario, buscar,
                        limite, desplazamiento)

    def obtener(self, s: SesionBD, id_vehiculo: int) -> dict[str, Any] | None:
        return _una(s.llamar("sp_obtener_unidad", id_vehiculo))

    def actualizar(self, s: SesionBD, id_vehiculo: int, numero_serie: str | None, nombre: str,
                   descripcion: str | None, microcontrolador: str | None, estado: str) -> None:
        s.llamar("sp_actualizar_unidad", id_vehiculo, numero_serie, nombre, descripcion,
                 microcontrolador, estado)

    def baja(self, s: SesionBD, id_vehiculo: int) -> None:
        s.llamar("sp_baja_unidad", id_vehiculo)

    def guardar_clave(self, s: SesionBD, id_vehiculo: int, clave_hash: str | None) -> None:
        s.llamar("sp_guardar_clave_dispositivo", id_vehiculo, clave_hash)

    def clave_hash(self, s: SesionBD, id_vehiculo: int) -> str | None:
        fila = _una(s.llamar("sp_obtener_clave_dispositivo", id_vehiculo))
        return fila["dispositivo_clave_hash"] if fila else None

    def contexto(self, s: SesionBD, id_vehiculo: int) -> dict[str, Any] | None:
        return _una(s.llamar("sp_contexto_acceso_unidad", id_vehiculo))


class AsignacionRepository:
    """sp_asignar_unidad · sp_liberar_unidad · sp_listar_asignaciones · sp_listar_unidades_usuario ·
    sp_otorgar_soporte · sp_revocar_soporte"""

    def asignar(self, s: SesionBD, id_vehiculo: int, id_usuario: int, id_admin: int | None) -> int:
        return int(s.llamar("sp_asignar_unidad", id_vehiculo, id_usuario, id_admin)[0]["id_asignacion"])

    def liberar(self, s: SesionBD, id_vehiculo: int) -> None:
        s.llamar("sp_liberar_unidad", id_vehiculo)

    def historial(self, s: SesionBD, id_vehiculo: int) -> list[dict[str, Any]]:
        return s.llamar("sp_listar_asignaciones", id_vehiculo)

    def unidades_de(self, s: SesionBD, id_usuario: int) -> list[dict[str, Any]]:
        return s.llamar("sp_listar_unidades_usuario", id_usuario)

    def otorgar_soporte(self, s: SesionBD, id_vehiculo: int, id_propietario: int,
                        minutos: int) -> dict[str, Any]:
        return s.llamar("sp_otorgar_soporte", id_vehiculo, id_propietario, minutos)[0]

    def revocar_soporte(self, s: SesionBD, id_vehiculo: int) -> None:
        s.llamar("sp_revocar_soporte", id_vehiculo)


class InvitadoRepository:
    """sp_listar_exhibicion · sp_iniciar_sesion_invitado · sp_obtener_sesion_invitado ·
    sp_finalizar_sesion_invitado · sp_listar_sesiones_invitado_vencidas"""

    def exhibicion(self, s: SesionBD) -> list[dict[str, Any]]:
        return s.llamar("sp_listar_exhibicion")

    def iniciar(self, s: SesionBD, id_vehiculo: int, token_hash: str, segundos: int) -> dict[str, Any]:
        return s.llamar("sp_iniciar_sesion_invitado", id_vehiculo, token_hash, segundos)[0]

    def obtener(self, s: SesionBD, token_hash: str) -> dict[str, Any] | None:
        return _una(s.llamar("sp_obtener_sesion_invitado", token_hash))

    def finalizar(self, s: SesionBD, id_sesion: int, motivo: str) -> None:
        s.llamar("sp_finalizar_sesion_invitado", id_sesion, motivo)

    def vencidas(self, s: SesionBD) -> list[dict[str, Any]]:
        return s.llamar("sp_listar_sesiones_invitado_vencidas")


class AuditoriaRepository:
    """sp_registrar_auditoria · sp_listar_auditoria · sp_dashboard"""

    def registrar(self, s: SesionBD, id_actor: int | None, rol: str, accion: str, recurso: str,
                  id_recurso: str | None, resultado: str, detalle: str | None) -> None:
        s.llamar("sp_registrar_auditoria", id_actor, rol, accion, recurso, id_recurso,
                 resultado, detalle)

    def listar(self, s: SesionBD, accion: str | None, recurso: str | None, id_actor: int | None,
               limite: int, desplazamiento: int) -> list[dict[str, Any]]:
        return s.llamar("sp_listar_auditoria", accion, recurso, id_actor, limite, desplazamiento)

    def dashboard(self, s: SesionBD) -> dict[str, Any]:
        return s.llamar("sp_dashboard")[0]
