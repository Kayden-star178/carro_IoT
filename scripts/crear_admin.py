"""Crea la primera cuenta de Administrador (o restablece su contraseña).

Uso, desde la carpeta del proyecto (la que tiene .env):
    Windows:  .venv\\Scripts\\python scripts\\crear_admin.py
    Linux:    .venv/bin/python scripts/crear_admin.py

* Usa la misma conexión que la API (.env, usuario api_iot con solo EXECUTE).
* La contraseña se escribe sin mostrarse y se guarda únicamente como hash Argon2id.
* No se escribe ninguna contraseña en archivos ni en la terminal.
"""

import getpass
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from pydantic import ValidationError  # noqa: E402

from app.core.config import Configuracion, ConfiguracionError  # noqa: E402
from app.core.database import BaseDatos  # noqa: E402
from app.core.security import Actor, HasherContrasenas, TipoActor  # noqa: E402
from app.models.administracion import UsuarioCrear  # noqa: E402
from app.repositories.catalogo_repository import AuditoriaRepository  # noqa: E402
from app.repositories.usuario_repository import SesionRepository, UsuarioRepository  # noqa: E402
from app.services.auditoria_service import AuditoriaService  # noqa: E402


def pedir_password() -> str:
    for _ in range(3):
        p1 = getpass.getpass("Contraseña (mínimo 10 caracteres, no se muestra): ")
        p2 = getpass.getpass("Repite la contraseña: ")
        if p1 != p2:
            print("  ✗ No coinciden. Intenta de nuevo.")
        elif len(p1) < HasherContrasenas.LONGITUD_MIN:
            print(f"  ✗ Debe tener al menos {HasherContrasenas.LONGITUD_MIN} caracteres.")
        else:
            return p1
    sys.exit("Demasiados intentos.")


def main() -> None:
    try:
        cfg = Configuracion.desde_entorno()
    except ConfiguracionError as exc:
        sys.exit(f"Error de configuración: {exc}")
    db, usuarios, sesiones = BaseDatos(cfg), UsuarioRepository(), SesionRepository()
    auditoria = AuditoriaService(db, AuditoriaRepository())
    hasher = HasherContrasenas()

    print("== Cuenta de Administrador ==")
    email = input("Correo: ").strip().lower()
    with db.sesion() as s:
        existente = usuarios.por_email(s, email)

    if existente:
        if existente["rol"] != "ADMIN":
            sys.exit("Ese correo pertenece a una cuenta de Usuario; usa otro correo.")
        if input("Ya existe. ¿Restablecer su contraseña? (s/n): ").strip().lower() != "s":
            sys.exit("Sin cambios.")
        password = pedir_password()
        with db.transaccion() as s:
            usuarios.actualizar_password(s, existente["id_usuario"], hasher.hash(password))
            usuarios.actualizar(s, existente["id_usuario"], existente["nombre"], "ADMIN", True)
            sesiones.revocar_de_usuario(s, existente["id_usuario"])
        auditoria.registrar(Actor(tipo=TipoActor.ADMIN, id_usuario=existente["id_usuario"]),
                            "RESTABLECER_PASSWORD", "usuario", existente["id_usuario"],
                            detalle={"via": "scripts/crear_admin.py"})
        print("✓ Contraseña restablecida y sesiones anteriores cerradas.")
        return

    nombre = input("Nombre completo: ").strip()
    password = pedir_password()
    try:
        datos = UsuarioCrear(email=email, nombre=nombre, password=password, rol="ADMIN")
    except ValidationError as exc:
        sys.exit("Datos inválidos: " + "; ".join(e["msg"] for e in exc.errors()))
    with db.transaccion() as s:
        id_usuario = usuarios.crear(s, datos.email, datos.nombre, hasher.hash(datos.password), "ADMIN")
    auditoria.registrar(Actor(tipo=TipoActor.ADMIN, id_usuario=id_usuario), "CREAR_ADMIN_INICIAL",
                        "usuario", id_usuario, detalle={"email": datos.email, "via": "scripts/crear_admin.py"})
    print(f"✓ Administrador creado (id {id_usuario}). Ya puedes iniciar sesión en /auth/login.")


if __name__ == "__main__":
    main()
