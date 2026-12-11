from typing import Any

from app.core.database import BaseDatos
from app.core.exceptions import ConflictoNegocio, ReglaNegocioInvalida
from app.models.comando import Comando
from app.models.estado import EstadoRespuesta, EstadoVehiculo, MovimientoSolicitud
from app.repositories.comando_repository import ComandoRepository
from app.repositories.estado_repository import EstadoRepository
from app.repositories.historial_repository import HistorialRepository
from app.services.validador import ValidadorRelaciones

NOMBRE_COMANDO_DETENER = "DETENER"


class EstadoService:
    """Último estado del vehículo y ejecución de movimientos individuales."""

    def __init__(self, db: BaseDatos, validador: ValidadorRelaciones, estados: EstadoRepository,
                 historial: HistorialRepository, comandos: ComandoRepository):
        self._db = db
        self._validar = validador
        self._estados = estados
        self._historial = historial
        self._comandos = comandos

    # ---------- consultas ----------
    def obtener(self, id_vehiculo: int, demo_en_ejecucion: bool) -> EstadoRespuesta:
        with self._db.sesion() as s:
            self._validar.vehiculo(s, id_vehiculo)
            fila = self._estados.obtener(s, id_vehiculo)
        return EstadoRespuesta(
            id_vehiculo=id_vehiculo,
            registrado=fila is not None,
            demo_en_ejecucion=demo_en_ejecucion,
            estado=EstadoVehiculo.model_validate(fila) if fila else None,
        )

    def estado_actual(self, id_vehiculo: int) -> EstadoVehiculo | None:
        """Para WebSocket: valida el vehículo y devuelve su último estado o None."""
        with self._db.sesion() as s:
            self._validar.vehiculo(s, id_vehiculo)
            fila = self._estados.obtener(s, id_vehiculo)
        return EstadoVehiculo.model_validate(fila) if fila else None

    # ---------- movimiento individual ----------
    def ejecutar_movimiento(self, id_vehiculo: int,
                            solicitud: MovimientoSolicitud) -> tuple[Comando, EstadoVehiculo]:
        """sp_actualizar_estado + sp_registrar_historial en UNA transacción.

        Si cualquier validación o SP falla, se hace ROLLBACK: ni estado ni historial cambian.
        """
        with self._db.transaccion() as s:
            self._validar.vehiculo(s, id_vehiculo, exigir_activo=True)
            comando = self._buscar_comando(s, id_vehiculo, solicitud)
            if not comando["activo"]:
                raise ConflictoNegocio(f"El comando {comando['nombre']} está inactivo.")

            # 'conectado' no se infiere de la petición HTTP: se conserva el valor registrado.
            conectado = self._conectado_actual(s, id_vehiculo)
            self._estados.actualizar(s, id_vehiculo, comando["id_comando"], conectado)
            self._historial.registrar(s, id_vehiculo, comando["id_comando"], solicitud.origen)
            estado = self._estados.obtener(s, id_vehiculo)
        # Aquí la transacción ya está confirmada (COMMIT) en RDS.
        return Comando.model_validate(comando), EstadoVehiculo.model_validate(estado)

    def _buscar_comando(self, s, id_vehiculo: int, solicitud: MovimientoSolicitud) -> dict[str, Any]:
        for comando in self._comandos.listar_por_vehiculo(s, id_vehiculo):
            if solicitud.id_comando is not None and comando["id_comando"] == solicitud.id_comando:
                return comando
            if solicitud.codigo is not None and comando["codigo"] == solicitud.codigo:
                return comando
        referencia = (f"id_comando={solicitud.id_comando}" if solicitud.id_comando is not None
                      else f"codigo={solicitud.codigo}")
        raise ReglaNegocioInvalida(
            f"El comando ({referencia}) no pertenece al catálogo del vehículo {id_vehiculo}."
        )

    def _conectado_actual(self, s, id_vehiculo: int) -> bool:
        fila = self._estados.obtener(s, id_vehiculo)
        return bool(fila["conectado"]) if fila else False

    # ---------- conexión ----------
    def actualizar_conexion(self, id_vehiculo: int, conectado: bool) -> EstadoVehiculo:
        """Cambia solo 'conectado', conservando el último comando. No genera historial."""
        with self._db.transaccion() as s:
            self._validar.vehiculo(s, id_vehiculo)
            fila = self._estados.obtener(s, id_vehiculo)
            id_comando = fila["id_comando"] if fila else None
            self._estados.actualizar(s, id_vehiculo, id_comando, conectado)
            return EstadoVehiculo.model_validate(self._estados.obtener(s, id_vehiculo))

    # ---------- usados por la DEMO (sin historial) ----------
    def aplicar_comando_demo(self, id_vehiculo: int, id_comando: int) -> None:
        """Solo sp_actualizar_estado. NUNCA sp_registrar_historial."""
        with self._db.transaccion() as s:
            conectado = self._conectado_actual(s, id_vehiculo)
            self._estados.actualizar(s, id_vehiculo, id_comando, conectado)

    def finalizar_seguro(self, id_vehiculo: int) -> Comando | None:
        """Al terminar/cancelar una DEMO deja como último comando DETENER, si existe en el catálogo."""
        with self._db.transaccion() as s:
            for comando in self._comandos.listar_por_vehiculo(s, id_vehiculo):
                if comando["nombre"].strip().upper() == NOMBRE_COMANDO_DETENER and comando["activo"]:
                    conectado = self._conectado_actual(s, id_vehiculo)
                    self._estados.actualizar(s, id_vehiculo, comando["id_comando"], conectado)
                    return Comando.model_validate(comando)
        return None
