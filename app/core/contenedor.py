"""Crea y conecta una sola vez todas las clases de la aplicación (inyección de dependencias)."""

from app.core.config import Configuracion
from app.core.database import BaseDatos
from app.core.security import AutorizadorApiKey, HasherContrasenas
from app.repositories.catalogo_repository import (
    AsignacionRepository,
    AuditoriaRepository,
    InvitadoRepository,
    ModeloRepository,
    UnidadRepository,
)
from app.repositories.comando_repository import ComandoRepository
from app.repositories.demo_repository import DemoRepository, MovimientoDemoRepository
from app.repositories.estado_repository import EstadoRepository
from app.repositories.historial_repository import HistorialRepository
from app.repositories.usuario_repository import SesionRepository, UsuarioRepository
from app.repositories.vehiculo_repository import VehiculoRepository
from app.services.acceso_service import AccesoService
from app.services.administracion_service import AdministracionService
from app.services.auditoria_service import AuditoriaService
from app.services.auth_service import AuthService
from app.services.comando_service import ComandoService
from app.services.demo_executor import DemoExecutor
from app.services.demo_service import DemoService
from app.services.estado_service import EstadoService
from app.services.historial_service import HistorialService
from app.services.invitado_service import InvitadoService
from app.services.validador import ValidadorRelaciones
from app.services.vehiculo_service import VehiculoService
from app.services.vigilante import TicketsWebSocket, Vigilante
from app.websocket.websocket_manager import WebSocketManager


class Contenedor:
    def __init__(self, configuracion: Configuracion):
        self.config = configuracion
        self.db = BaseDatos(configuracion)
        self.autorizador = AutorizadorApiKey(configuracion)

        repo_vehiculos = VehiculoRepository()
        repo_comandos = ComandoRepository()
        repo_estados = EstadoRepository()
        repo_historial = HistorialRepository()
        repo_demos = DemoRepository()
        repo_movimientos = MovimientoDemoRepository()

        validador = ValidadorRelaciones(repo_vehiculos, repo_comandos, repo_demos, repo_movimientos)

        self.vehiculos = VehiculoService(self.db, validador, repo_vehiculos, repo_comandos,
                                         repo_estados, repo_demos)
        self.comandos = ComandoService(self.db, validador, repo_comandos)
        self.estados = EstadoService(self.db, validador, repo_estados, repo_historial, repo_comandos)
        self.historial = HistorialService(self.db, validador, repo_historial,
                                          configuracion.historial_limite)
        self.demos = DemoService(self.db, validador, repo_demos, repo_movimientos, repo_comandos,
                                 UnidadRepository(), ModeloRepository())

        self.ws = WebSocketManager()
        self.ejecutor_demos = DemoExecutor(self.demos, self.estados, self.ws)

        # ---- Práctica 4.3: identidad, autorización y administración ----
        repo_usuarios = UsuarioRepository()
        repo_sesiones = SesionRepository()
        repo_modelos = ModeloRepository()
        repo_unidades = UnidadRepository()
        repo_invitados = InvitadoRepository()
        hasher = HasherContrasenas()

        self.auditoria = AuditoriaService(self.db, AuditoriaRepository())
        self.auth = AuthService(self.db, configuracion, repo_usuarios, repo_sesiones, repo_invitados,
                                self.autorizador, hasher, self.auditoria)
        self.acceso = AccesoService(self.db, configuracion, repo_unidades, repo_modelos,
                                    repo_comandos, self.auditoria)
        self.admin = AdministracionService(self.db, repo_usuarios, repo_sesiones, repo_modelos,
                                           repo_unidades, AsignacionRepository(), hasher,
                                           self.auditoria)
        self.invitados = InvitadoService(self.db, configuracion, repo_invitados, repo_unidades,
                                         self.acceso, self.auditoria)
        self.tickets_ws = TicketsWebSocket()
        self.vigilante = Vigilante(self)

    def url_websocket(self, id_vehiculo: int | str) -> str:
        base = self.config.url_publica.replace("http://", "ws://").replace("https://", "wss://")
        return f"{base}/ws/vehiculos/{id_vehiculo}"
