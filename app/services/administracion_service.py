"""Operaciones del Administrador y del comprador. Cada cambio queda en la bitácora."""

from typing import Any

from app.core.database import BaseDatos
from app.core.exceptions import ConflictoNegocio, RecursoNoEncontrado, ReglaNegocioInvalida
from app.core.security import PREFIJO_DISPOSITIVO, Actor, HasherContrasenas, generar_token
from app.models.administracion import (
    CapacidadGuardar,
    ModeloActualizar,
    ModeloCrear,
    UnidadActualizar,
    UnidadRegistrar,
    UsuarioActualizar,
    UsuarioCrear,
)
from app.repositories.catalogo_repository import (
    AsignacionRepository,
    ModeloRepository,
    UnidadRepository,
)
from app.repositories.usuario_repository import SesionRepository, UsuarioRepository
from app.services.auditoria_service import AuditoriaService


class AdministracionService:
    def __init__(self, db: BaseDatos, usuarios: UsuarioRepository, sesiones: SesionRepository,
                 modelos: ModeloRepository, unidades: UnidadRepository,
                 asignaciones: AsignacionRepository, hasher: HasherContrasenas,
                 auditoria: AuditoriaService):
        self._db = db
        self._usuarios = usuarios
        self._sesiones = sesiones
        self._modelos = modelos
        self._unidades = unidades
        self._asig = asignaciones
        self._hasher = hasher
        self._aud = auditoria

    # ======================= usuarios =======================
    def listar_usuarios(self, rol: str | None, buscar: str | None, limite: int,
                        desplazamiento: int) -> tuple[int, list[dict[str, Any]]]:
        with self._db.sesion() as s:
            filas = self._usuarios.listar(s, rol, buscar, limite, desplazamiento)
        return (int(filas[0]["total"]) if filas else 0), filas

    def obtener_usuario(self, id_usuario: int) -> dict[str, Any]:
        with self._db.sesion() as s:
            fila = self._usuarios.obtener(s, id_usuario)
        if not fila or fila["eliminado_en"]:
            raise RecursoNoEncontrado(f"El usuario {id_usuario} no existe.")
        return fila

    def crear_usuario(self, actor: Actor, datos: UsuarioCrear) -> dict[str, Any]:
        with self._db.transaccion() as s:
            if self._usuarios.por_email(s, datos.email):
                raise ConflictoNegocio("Ya existe una cuenta con ese correo.")
            id_usuario = self._usuarios.crear(s, datos.email, datos.nombre,
                                              self._hasher.hash(datos.password), datos.rol)
            fila = self._usuarios.obtener(s, id_usuario)
        self._aud.registrar(actor, "CREAR_USUARIO", "usuario", id_usuario,
                            detalle={"email": datos.email, "rol": datos.rol})
        return fila

    def actualizar_usuario(self, actor: Actor, id_usuario: int,
                           cambios: UsuarioActualizar) -> dict[str, Any]:
        actual = self.obtener_usuario(id_usuario)
        nuevo = {"nombre": actual["nombre"], "rol": actual["rol"], "activo": bool(actual["activo"])}
        nuevo.update(cambios.model_dump(exclude_unset=True, exclude_none=True))
        if id_usuario == actor.id_usuario and (nuevo["rol"] != "ADMIN" or not nuevo["activo"]):
            raise ReglaNegocioInvalida("No puedes quitarte el rol de administrador ni desactivarte.")
        with self._db.transaccion() as s:
            # El SP revoca las sesiones si cambia el rol o se desactiva la cuenta.
            self._usuarios.actualizar(s, id_usuario, nuevo["nombre"], nuevo["rol"], nuevo["activo"])
            fila = self._usuarios.obtener(s, id_usuario)
        self._aud.registrar(actor, "ACTUALIZAR_USUARIO", "usuario", id_usuario,
                            detalle={"antes": {k: actual[k] for k in nuevo}, "despues": nuevo})
        return fila

    def restablecer_password(self, actor: Actor, id_usuario: int, password: str) -> None:
        self.obtener_usuario(id_usuario)
        with self._db.transaccion() as s:
            self._usuarios.actualizar_password(s, id_usuario, self._hasher.hash(password))
            self._sesiones.revocar_de_usuario(s, id_usuario)
        self._aud.registrar(actor, "RESTABLECER_PASSWORD", "usuario", id_usuario)

    # ======================= modelos y capacidades =======================
    def listar_modelos(self, solo_activos: bool) -> list[dict[str, Any]]:
        with self._db.sesion() as s:
            return self._modelos.listar(s, solo_activos)

    def obtener_modelo(self, id_modelo: int) -> dict[str, Any]:
        with self._db.sesion() as s:
            fila = self._modelos.obtener(s, id_modelo)
            if not fila:
                raise RecursoNoEncontrado(f"El modelo {id_modelo} no existe.")
            fila["capacidades"] = self._modelos.capacidades(s, id_modelo)
        return fila

    def crear_modelo(self, actor: Actor, datos: ModeloCrear) -> dict[str, Any]:
        with self._db.transaccion() as s:
            id_modelo = self._modelos.crear(s, datos.nombre, datos.descripcion, datos.imagen)
        self._aud.registrar(actor, "CREAR_MODELO", "modelo", id_modelo, detalle=datos.model_dump())
        return self.obtener_modelo(id_modelo)

    def actualizar_modelo(self, actor: Actor, id_modelo: int, cambios: ModeloActualizar) -> dict[str, Any]:
        actual = self.obtener_modelo(id_modelo)
        nuevo = {k: actual[k] for k in ("nombre", "descripcion", "imagen", "activo")}
        nuevo.update(cambios.model_dump(exclude_unset=True))
        with self._db.transaccion() as s:
            self._modelos.actualizar(s, id_modelo, nuevo["nombre"], nuevo["descripcion"],
                                     nuevo["imagen"], bool(nuevo["activo"]))
        self._aud.registrar(actor, "ACTUALIZAR_MODELO", "modelo", id_modelo,
                            detalle=cambios.model_dump(exclude_unset=True))
        return self.obtener_modelo(id_modelo)

    def guardar_capacidad(self, actor: Actor, id_modelo: int, datos: CapacidadGuardar) -> dict[str, Any]:
        self.obtener_modelo(id_modelo)
        if datos.tipo == "PARO" and datos.duracion_max_ms != 0:
            raise ReglaNegocioInvalida("Una capacidad de tipo PARO tiene duracion_max_ms = 0.")
        with self._db.transaccion() as s:
            self._modelos.guardar_capacidad(s, id_modelo, datos.codigo, datos.nombre, datos.tipo,
                                            datos.duracion_max_ms, datos.permitido_invitado)
        self._aud.registrar(actor, "GUARDAR_CAPACIDAD", "modelo", id_modelo, detalle=datos.model_dump())
        return self.obtener_modelo(id_modelo)

    def eliminar_capacidad(self, actor: Actor, id_modelo: int, codigo: int) -> dict[str, Any]:
        modelo = self.obtener_modelo(id_modelo)
        if not any(c["codigo"] == codigo for c in modelo["capacidades"]):
            raise RecursoNoEncontrado(f"El modelo {id_modelo} no tiene la capacidad {codigo}.")
        with self._db.transaccion() as s:
            self._modelos.eliminar_capacidad(s, id_modelo, codigo)
        self._aud.registrar(actor, "ELIMINAR_CAPACIDAD", "modelo", id_modelo, detalle={"codigo": codigo})
        return self.obtener_modelo(id_modelo)

    # ======================= unidades =======================
    def listar_unidades(self, estado: str | None, id_modelo: int | None, id_propietario: int | None,
                        buscar: str | None, limite: int,
                        desplazamiento: int) -> tuple[int, list[dict[str, Any]]]:
        with self._db.sesion() as s:
            filas = self._unidades.listar(s, estado, id_modelo, id_propietario, buscar,
                                          limite, desplazamiento)
        return (int(filas[0]["total"]) if filas else 0), filas

    def obtener_unidad(self, id_vehiculo: int, incluir_bajas: bool = True) -> dict[str, Any]:
        with self._db.sesion() as s:
            fila = self._unidades.obtener(s, id_vehiculo)
        if not fila or (fila["eliminado_en"] and not incluir_bajas):
            raise RecursoNoEncontrado(f"La unidad {id_vehiculo} no existe.")
        return fila

    def registrar_unidad(self, actor: Actor, datos: UnidadRegistrar) -> dict[str, Any]:
        modelo = self.obtener_modelo(datos.id_modelo)
        if not modelo["activo"]:
            raise ReglaNegocioInvalida("El modelo está inactivo.")
        if not modelo["capacidades"]:
            raise ReglaNegocioInvalida("Define las capacidades del modelo antes de registrar unidades.")
        with self._db.transaccion() as s:
            # El SP copia las capacidades del modelo al catálogo de comandos de la unidad.
            id_vehiculo = self._unidades.registrar(s, datos.id_modelo, datos.numero_serie, datos.nombre,
                                                   datos.descripcion, datos.microcontrolador,
                                                   datos.estado_comercial)
        self._aud.registrar(actor, "REGISTRAR_UNIDAD", "unidad", id_vehiculo, detalle=datos.model_dump())
        return self.obtener_unidad(id_vehiculo)

    def actualizar_unidad(self, actor: Actor, id_vehiculo: int, cambios: UnidadActualizar) -> dict[str, Any]:
        actual = self.obtener_unidad(id_vehiculo, incluir_bajas=False)
        nuevo = {k: actual[k] for k in ("numero_serie", "nombre", "descripcion", "microcontrolador",
                                        "estado_comercial")}
        nuevo.update(cambios.model_dump(exclude_unset=True))
        if actual["id_propietario"] and nuevo["estado_comercial"] != "ASIGNADO":
            raise ConflictoNegocio("La unidad está asignada a un cliente: libérala antes de cambiar su estado.")
        with self._db.transaccion() as s:
            self._unidades.actualizar(s, id_vehiculo, nuevo["numero_serie"], nuevo["nombre"],
                                      nuevo["descripcion"], nuevo["microcontrolador"],
                                      nuevo["estado_comercial"])
        self._aud.registrar(actor, "ACTUALIZAR_UNIDAD", "unidad", id_vehiculo,
                            detalle=cambios.model_dump(exclude_unset=True))
        return self.obtener_unidad(id_vehiculo)

    def baja_unidad(self, actor: Actor, id_vehiculo: int) -> dict[str, Any]:
        """Baja LÓGICA: conserva historial, estado, comandos y DEMO (nunca borra en cascada)."""
        actual = self.obtener_unidad(id_vehiculo)
        if actual["eliminado_en"]:
            raise ConflictoNegocio("La unidad ya estaba dada de baja.")
        with self._db.transaccion() as s:
            self._unidades.baja(s, id_vehiculo)
        self._aud.registrar(actor, "BAJA_UNIDAD", "unidad", id_vehiculo,
                            detalle={"propietario": actual["id_propietario"]})
        return self.obtener_unidad(id_vehiculo)

    def asignar(self, actor: Actor, id_vehiculo: int, id_usuario: int) -> dict[str, Any]:
        unidad = self.obtener_unidad(id_vehiculo, incluir_bajas=False)
        usuario = self.obtener_usuario(id_usuario)
        if usuario["rol"] != "USUARIO" or not usuario["activo"]:
            raise ReglaNegocioInvalida("Solo se asignan unidades a cuentas de Usuario activas.")
        if unidad["id_propietario"] == id_usuario:
            raise ConflictoNegocio("La unidad ya está asignada a ese usuario.")
        with self._db.transaccion() as s:
            # Cierra la asignación anterior (REASIGNADA) y revoca su soporte en el mismo SP.
            self._asig.asignar(s, id_vehiculo, id_usuario, actor.id_usuario)
        self._aud.registrar(actor, "ASIGNAR_UNIDAD", "unidad", id_vehiculo,
                            detalle={"id_usuario": id_usuario, "anterior": unidad["id_propietario"]})
        return self.obtener_unidad(id_vehiculo)

    def liberar(self, actor: Actor, id_vehiculo: int) -> dict[str, Any]:
        unidad = self.obtener_unidad(id_vehiculo, incluir_bajas=False)
        if not unidad["id_propietario"]:
            raise ConflictoNegocio("La unidad no está asignada.")
        with self._db.transaccion() as s:
            self._asig.liberar(s, id_vehiculo)
        self._aud.registrar(actor, "LIBERAR_UNIDAD", "unidad", id_vehiculo,
                            detalle={"anterior": unidad["id_propietario"]})
        return self.obtener_unidad(id_vehiculo)

    def asignaciones(self, id_vehiculo: int) -> list[dict[str, Any]]:
        self.obtener_unidad(id_vehiculo)
        with self._db.sesion() as s:
            return self._asig.historial(s, id_vehiculo)

    def generar_clave_dispositivo(self, actor: Actor, id_vehiculo: int) -> str:
        self.obtener_unidad(id_vehiculo, incluir_bajas=False)
        clave, clave_hash = generar_token(PREFIJO_DISPOSITIVO)
        with self._db.transaccion() as s:
            self._unidades.guardar_clave(s, id_vehiculo, clave_hash)
        self._aud.registrar(actor, "GENERAR_CLAVE_DISPOSITIVO", "unidad", id_vehiculo)
        return clave

    # ======================= comprador =======================
    def mis_unidades(self, actor: Actor) -> list[dict[str, Any]]:
        with self._db.sesion() as s:
            return self._asig.unidades_de(s, actor.id_usuario)

    def _propia(self, actor: Actor, id_vehiculo: int) -> None:
        if not any(u["id_vehiculo"] == id_vehiculo for u in self.mis_unidades(actor)):
            raise RecursoNoEncontrado(f"El vehículo {id_vehiculo} no existe.")

    def otorgar_soporte(self, actor: Actor, id_vehiculo: int, minutos: int) -> dict[str, Any]:
        self._propia(actor, id_vehiculo)
        with self._db.transaccion() as s:
            fila = self._asig.otorgar_soporte(s, id_vehiculo, actor.id_usuario, minutos)
        self._aud.registrar(actor, "OTORGAR_SOPORTE", "unidad", id_vehiculo, detalle={"minutos": minutos})
        return {"id_vehiculo": id_vehiculo, "expira_en": fila["expira_en"]}

    def revocar_soporte(self, actor: Actor, id_vehiculo: int) -> None:
        self._propia(actor, id_vehiculo)
        with self._db.transaccion() as s:
            self._asig.revocar_soporte(s, id_vehiculo)
        self._aud.registrar(actor, "REVOCAR_SOPORTE", "unidad", id_vehiculo)
