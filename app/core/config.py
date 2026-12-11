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

    VARIABLES_OBLIGATORIAS = (
        "DB_HOST",
        "DB_USER",
        "DB_PASSWORD",
        "API_KEY_OPERADOR",
        "API_KEY_ADMIN",
    )

    @staticmethod
    def origenes_cors_desde_entorno() -> tuple[str, ...]:
        cors = os.getenv(
            "CORS_ORIGENES",
            "https://kayden-star178.github.io,http://localhost:5500,http://127.0.0.1:5500",
        )
        return tuple(o.strip().rstrip("/") for o in cors.split(",") if o.strip())

    @classmethod
    def desde_entorno(cls) -> "Configuracion":
        faltantes = [v for v in cls.VARIABLES_OBLIGATORIAS if not os.getenv(v)]
        if faltantes:
            raise ConfiguracionError(
                "Faltan variables de entorno: "
                + ", ".join(faltantes)
                + ". Copia .env.example como .env y complétalo."
            )

        operador = os.environ["API_KEY_OPERADOR"]
        admin = os.environ["API_KEY_ADMIN"]
        if operador == admin:
            raise ConfiguracionError("API_KEY_OPERADOR y API_KEY_ADMIN deben ser distintas.")

        try:
            puerto = int(os.getenv("DB_PORT", "3306"))
            timeout = int(os.getenv("DB_CONNECT_TIMEOUT", "5"))
        except ValueError as exc:
            raise ConfiguracionError("DB_PORT y DB_CONNECT_TIMEOUT deben ser números enteros.") from exc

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
        )
