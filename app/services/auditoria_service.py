import json
import logging
from typing import Any

from app.core.database import BaseDatos
from app.core.security import Actor
from app.repositories.catalogo_repository import AuditoriaRepository

logger = logging.getLogger(__name__)

# Nunca se escriben en la bitácora, aunque lleguen en "detalle".
CAMPOS_SECRETOS = {"password", "password_nueva", "password_actual", "token", "clave", "ticket"}


class AuditoriaService:
    """Bitácora de acciones sensibles. Un fallo al registrar no interrumpe la operación."""

    def __init__(self, db: BaseDatos, repo: AuditoriaRepository):
        self._db = db
        self._repo = repo

    def registrar(self, actor: Actor | None, accion: str, recurso: str,
                  id_recurso: Any = None, resultado: str = "OK",
                  detalle: dict[str, Any] | None = None) -> None:
        limpio = {k: v for k, v in (detalle or {}).items() if k not in CAMPOS_SECRETOS}
        try:
            with self._db.transaccion() as s:
                self._repo.registrar(
                    s,
                    actor.id_usuario if actor else None,
                    actor.rol_auditoria if actor else "SISTEMA",
                    accion[:40], recurso[:30],
                    None if id_recurso is None else str(id_recurso)[:40],
                    resultado,
                    json.dumps(limpio, ensure_ascii=False, default=str) if limpio else None,
                )
        except Exception:
            logger.warning("No se pudo registrar auditoría %s/%s", accion, recurso, exc_info=True)

    def listar(self, accion: str | None, recurso: str | None, id_actor: int | None,
               limite: int, desplazamiento: int) -> tuple[int, list[dict[str, Any]]]:
        with self._db.sesion() as s:
            filas = self._repo.listar(s, accion, recurso, id_actor, limite, desplazamiento)
        for f in filas:
            if isinstance(f.get("detalle"), str):
                try:
                    f["detalle"] = json.loads(f["detalle"])
                except ValueError:
                    pass
        return (int(filas[0]["total"]) if filas else 0), filas

    def dashboard(self) -> dict[str, Any]:
        with self._db.sesion() as s:
            return self._repo.dashboard(s)
