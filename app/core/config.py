"""Configuración de la aplicación leída exclusivamente desde variables de entorno."""

import os
from dataclasses import dataclass, field
from pathlib import Path

from dotenv import load_dotenv

RAIZ_PROYECTO = Path(__file__).resolve().parents[2]

# Carga .env si existe (nunca se sube a GitHub). utf-8-sig tolera el BOM que agrega
# el Bloc de notas de Windows al guardar.
load_dotenv(RAIZ_PROYECTO / ".env", encoding="utf-8-sig")


class ConfiguracionError(RuntimeError):
    """Falta una variable de entorno obligatoria o tiene un valor inválido."""


@dataclass(frozen=True)
class Configuracion:
    """Valores de conexión y seguridad. Los secretos no aparecen en repr()."""

    db_host: str
    db_port: int
    db_user: str
    db_password: str = field(repr=False)
    db_name: str = "vehiculo_iot"
    db_ssl_ca: str | None = None
    db_connect_timeout: int = 5
    api_key_operador: str = field(default="", repr=False)
    api_key_admin: str = field(default="", repr=False)
    historial_limite: int = 10
    url_publica: str = "http://localhost:8000"
    cors_origenes: tuple[str, ...] = ()
    # Práctica 4.3
    modo_legado: bool = False         # 1 = transición: acepta X-API-Key y lectura anónima (práctica 2.5)
    sesion_horas: int = 8             # duración de la sesión de Administrador/Usuario
    invitado_segundos: int = 300      # 5 minutos por sesión de invitado

    VARIABLES_OBLIGATORIAS = (
        "DB_HOST",
        "DB_USER",
        "DB_PASSWORD",
    )
    VARIABLES_LEGADO = ("API_KEY_OPERADOR", "API_KEY_ADMIN")

    @staticmethod
    def _bool(nombre: str, defecto: bool) -> bool:
        valor = os.getenv(nombre)
        if valor is None or not valor.strip():
            return defecto
        return valor.strip().lower() in ("1", "true", "si", "sí", "yes", "on")

    @staticmethod
    def origenes_cors_desde_entorno() -> tuple[str, ...]:
        cors = os.getenv(
            "CORS_ORIGENES",
            "https://kayden-star178.github.io,http://localhost:5500,http://127.0.0.1:5500",
        )
        return tuple(o.strip().rstrip("/") for o in cors.split(",") if o.strip())

    @classmethod
    def desde_entorno(cls) -> "Configuracion":
        # Seguro por omisión (etapa 9): sin MODO_LEGADO en el .env, el modo de transición está APAGADO.
        modo_legado = cls._bool("MODO_LEGADO", False)
        obligatorias = cls.VARIABLES_OBLIGATORIAS + (cls.VARIABLES_LEGADO if modo_legado else ())
        faltantes = [v for v in obligatorias if not os.getenv(v)]
        if faltantes:
            raise ConfiguracionError(
                "Faltan variables de entorno: "
                + ", ".join(faltantes)
                + ". Copia .env.example como .env y complétalo."
            )

        operador = os.getenv("API_KEY_OPERADOR", "")
        admin = os.getenv("API_KEY_ADMIN", "")
        if modo_legado and operador == admin:
            raise ConfiguracionError("API_KEY_OPERADOR y API_KEY_ADMIN deben ser distintas.")

        try:
            puerto = int(os.getenv("DB_PORT", "3306"))
            timeout = int(os.getenv("DB_CONNECT_TIMEOUT", "5"))
            sesion_horas = int(os.getenv("SESION_HORAS", "8"))
        except ValueError as exc:
            raise ConfiguracionError(
                "DB_PORT, DB_CONNECT_TIMEOUT y SESION_HORAS deben ser números enteros.") from exc
        if not 1 <= sesion_horas <= 24:
            raise ConfiguracionError("SESION_HORAS debe estar entre 1 y 24.")

        url_publica = os.getenv("URL_PUBLICA", "http://localhost:8000").rstrip("/")
        if not url_publica.startswith(("http://", "https://")):
            raise ConfiguracionError("URL_PUBLICA debe empezar con http:// o https://")

        # Orígenes web autorizados por CORS (solo esquema + dominio, sin ruta ni "/").
        cors_origenes = cls.origenes_cors_desde_entorno()

        return cls(
            db_host=os.environ["DB_HOST"],
            db_port=puerto,
            db_user=os.environ["DB_USER"],
            db_password=os.environ["DB_PASSWORD"],
            db_name=os.getenv("DB_NAME", "vehiculo_iot"),
            db_ssl_ca=os.getenv("DB_SSL_CA") or None,
            db_connect_timeout=timeout,
            api_key_operador=operador,
            api_key_admin=admin,
            url_publica=url_publica,
            cors_origenes=cors_origenes,
            modo_legado=modo_legado,
            sesion_horas=sesion_horas,
        )
