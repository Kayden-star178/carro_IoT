from app.core.database import BaseDatos
from app.models.comando import Comando, ComandoActualizar, ComandoCrear
from app.repositories.comando_repository import ComandoRepository
from app.services.validador import ValidadorRelaciones


class ComandoService:
    """Administra el CATÁLOGO de comandos. Ejecutar un movimiento es EstadoService."""

    def __init__(self, db: BaseDatos, validador: ValidadorRelaciones, comandos: ComandoRepository):
        self._db = db
        self._validar = validador
        self._comandos = comandos

    def listar(self, id_vehiculo: int) -> list[Comando]:
        with self._db.sesion() as s:
            self._validar.vehiculo(s, id_vehiculo)
            return [Comando.model_validate(c) for c in self._comandos.listar_por_vehiculo(s, id_vehiculo)]

    def crear(self, id_vehiculo: int, datos: ComandoCrear) -> Comando:
        with self._db.transaccion() as s:
            self._validar.vehiculo(s, id_vehiculo)
            nuevo_id = self._comandos.crear(s, id_vehiculo, datos.nombre, datos.codigo, datos.descripcion)
            return Comando.model_validate(self._validar.comando(s, id_vehiculo, nuevo_id))

    def actualizar(self, id_vehiculo: int, id_comando: int, cambios: ComandoActualizar) -> Comando:
        with self._db.transaccion() as s:
            self._validar.vehiculo(s, id_vehiculo)
            actual = self._validar.comando(s, id_vehiculo, id_comando)
            final = {**actual, **cambios.model_dump(exclude_unset=True)}
            self._comandos.actualizar(
                s, id_comando, final["nombre"], final["codigo"], final["descripcion"], bool(final["activo"])
            )
            return Comando.model_validate(self._validar.comando(s, id_vehiculo, id_comando))

    def eliminar(self, id_vehiculo: int, id_comando: int) -> None:
        with self._db.transaccion() as s:
            self._validar.vehiculo(s, id_vehiculo)
            self._validar.comando(s, id_vehiculo, id_comando)
            # Si el comando está en una DEMO, la FK RESTRICT lanza IntegrityError -> 409.
            self._comandos.eliminar(s, id_comando)
