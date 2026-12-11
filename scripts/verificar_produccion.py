"""Verificación final de la práctica 4.3 contra el servidor real (solo lectura).

Uso, desde la carpeta del proyecto en tu PC:
    .venv\\Scripts\\python scripts\\verificar_produccion.py
    (opcional) --api https://carro-iot-ketzenia.duckdns.org  --unidad 2

No modifica nada en RDS: solo consulta. Pide tu correo y contraseña de Administrador
(la contraseña no se muestra ni se guarda) y al final cierra la sesión que abrió.
Imprime una tabla de resultados para usarla como evidencia.
"""

import argparse
import asyncio
import getpass
import json
import sys
import urllib.error
import urllib.request

import websockets

RESULTADOS: list[tuple[bool, str, str]] = []


def registrar(ok: bool, prueba: str, detalle: str = "") -> None:
    RESULTADOS.append((ok, prueba, detalle))
    print(f"  {'OK  ' if ok else 'FALLA'}  {prueba}" + (f"  ({detalle})" if detalle else ""))


def http(metodo: str, url: str, cuerpo: dict | None = None, encabezados: dict | None = None) -> tuple[int, dict | None]:
    datos = json.dumps(cuerpo).encode() if cuerpo is not None else None
    req = urllib.request.Request(url, data=datos, method=metodo,
                                 headers={"Content-Type": "application/json", **(encabezados or {})})
    try:
        with urllib.request.urlopen(req, timeout=15) as r:
            texto = r.read().decode()
            return r.status, (json.loads(texto) if texto else None)
    except urllib.error.HTTPError as e:
        texto = e.read().decode()
        try:
            return e.code, json.loads(texto)
        except ValueError:
            return e.code, None


async def cierre_ws(url: str, encabezados: dict | None = None) -> int | None:
    """Abre un WebSocket y devuelve el código con que lo cierra el servidor (None si no lo cierra)."""
    try:
        async with websockets.connect(url, additional_headers=encabezados or {}, open_timeout=10) as ws:
            try:
                while True:
                    await asyncio.wait_for(ws.recv(), timeout=5)
            except websockets.ConnectionClosed as e:
                return e.rcvd.code if e.rcvd else None
            except asyncio.TimeoutError:
                return None
    except websockets.ConnectionClosed as e:
        return e.rcvd.code if e.rcvd else None


async def primer_evento(url: str) -> dict | None:
    async with websockets.connect(url, open_timeout=10) as ws:
        return json.loads(await asyncio.wait_for(ws.recv(), timeout=10))


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--api", default="https://carro-iot-ketzenia.duckdns.org")
    ap.add_argument("--unidad", type=int, default=2)
    a = ap.parse_args()
    api, u = a.api.rstrip("/"), a.unidad
    ws_base = api.replace("https://", "wss://").replace("http://", "ws://")

    print(f"\n== Verificación de producción · {api} · unidad {u}\n")
    print("-- Servicio")
    s, d = http("GET", f"{api}/salud")
    registrar(s == 200 and d == {"api": "ok", "rds": "ok"}, "API y RDS disponibles", json.dumps(d))
    s, d = http("GET", f"{api}/")
    registrar(s == 200 and str(d.get("version", "")).startswith("4.3"), "versión 4.3 desplegada", str(d.get("version")))

    print("-- Sin sesión (modo final: MODO_LEGADO=0)")
    s, _ = http("GET", f"{api}/vehiculos/{u}/estado")
    registrar(s == 401, "leer el estado sin sesión es rechazado", f"HTTP {s}")
    s, _ = http("POST", f"{api}/vehiculos/{u}/movimientos", {"codigo": 0}, {"X-API-Key": "clave-de-prueba-inexistente"})
    registrar(s == 401, "X-API-Key (clave compartida) ya no se acepta", f"HTTP {s}")
    codigo = asyncio.run(cierre_ws(f"{ws_base}/ws/vehiculos/{u}"))
    registrar(codigo == 4401, "WebSocket sin credenciales es cerrado", f"código {codigo}")
    codigo = asyncio.run(cierre_ws(f"{ws_base}/ws/vehiculos/{u}", {"X-Device-Key": "dev_clave_falsa_de_verificacion"}))
    registrar(codigo == 4403, "WebSocket con clave de dispositivo falsa es cerrado", f"código {codigo}")
    s, _ = http("GET", f"{api}/admin/dashboard")
    registrar(s == 401, "panel de administración sin sesión es rechazado", f"HTTP {s}")
    s, d = http("GET", f"{api}/exhibicion")
    registrar(s == 200 and isinstance(d, list), "catálogo de invitado sigue siendo público",
              f"{len(d) if isinstance(d, list) else 0} unidad(es) en exhibición")
    if isinstance(d, list) and d:
        texto = json.dumps(d).lower()
        registrar("email" not in texto and "propietario" not in texto, "el catálogo no expone datos de compradores")

    print("-- Con sesión de Administrador")
    email = input("  Correo de Administrador: ").strip()
    password = getpass.getpass("  Contraseña (no se muestra): ")
    s, d = http("POST", f"{api}/auth/login", {"email": email, "password": password})
    password = ""
    if s != 200:
        registrar(False, "iniciar sesión", f"HTTP {s}: {d.get('mensaje') if d else ''}")
        return resumen()
    token = d["token"]
    B = {"Authorization": f"Bearer {token}"}
    registrar(d["usuario"]["rol"] == "ADMIN", "inicio de sesión como Administrador")
    s, d = http("GET", f"{api}/admin/dashboard", encabezados=B)
    registrar(s == 200, "panel de administración", f"{d.get('unidades')} unidades, {d.get('clientes')} clientes" if d else "")
    s, d = http("GET", f"{api}/vehiculos/{u}/estado", encabezados=B)
    conectado = bool(d and d.get("estado", {}).get("conectado"))
    registrar(s == 200, "leer el estado con sesión", f"último comando: {d.get('estado', {}).get('comando') if d else '—'}")
    registrar(conectado, "ESP8266 conectado con su clave propia (Vehículo en línea)",
              "conectado" if conectado else "el ESP8266 no está conectado")
    s, d = http("POST", f"{api}/vehiculos/{u}/ws-ticket", encabezados=B)
    if s == 200 and d.get("ticket"):
        ev = asyncio.run(primer_evento(f"{ws_base}/ws/vehiculos/{u}?ticket={d['ticket']}"))
        registrar(ev and ev.get("tipo") == "estado_actual", "WebSocket con ticket de un solo uso")
        codigo = asyncio.run(cierre_ws(f"{ws_base}/ws/vehiculos/{u}?ticket={d['ticket']}"))
        registrar(codigo == 4401, "el mismo ticket no se puede reutilizar", f"código {codigo}")
    else:
        registrar(False, "pedir ticket de WebSocket", f"HTTP {s}")
    s, d = http("GET", f"{api}/admin/auditoria?limite=5", encabezados=B)
    registrar(s == 200 and d.get("total", 0) > 0, "bitácora con registros", f"{d.get('total')} en total" if d else "")
    s, _ = http("POST", f"{api}/auth/logout", encabezados=B)
    registrar(s == 200, "cerrar sesión")
    s, _ = http("GET", f"{api}/auth/yo", encabezados=B)
    registrar(s == 401, "el token cerrado ya no sirve", f"HTTP {s}")
    resumen()


def resumen() -> None:
    bien = sum(1 for ok, _, _ in RESULTADOS if ok)
    print(f"\n== Resultado: {bien}/{len(RESULTADOS)} verificaciones correctas\n")
    sys.exit(0 if bien == len(RESULTADOS) else 1)


if __name__ == "__main__":
    main()
