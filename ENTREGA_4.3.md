# Entrega — Práctica 4.3: Plataforma de administración IoT

**Alumna:** Ketzenia Irene Godinez Olivo · **Curso:** Implementación de soluciones IoT
**Repositorio:** `Kayden-star178/carro_IoT` · **App:** `https://kayden-star178.github.io/carro_IoT/`
**API:** `https://carro-iot-ketzenia.duckdns.org` (EC2 Windows Server + Caddy + FastAPI) · **BD:** Amazon RDS MySQL 8.4

---

## 1. Qué se construyó

Una plataforma para **vender, asignar y operar** vehículos IoT, construida sobre la API de las
prácticas 2.5–4.2 **sin migraciones destructivas** y con el navegador **sin acceso directo a RDS**.

| Rol | Cómo entra | Qué puede hacer |
|---|---|---|
| **Administrador** | Correo y contraseña | Cuentas, modelos y capacidades, unidades físicas, asignación a clientes, clave de cada ESP8266, bitácora, panel. DEMO de fábrica. Opera unidades de clientes **solo** con su autorización de soporte. |
| **Usuario (comprador)** | Correo y contraseña | Solo **sus** unidades: control, monitoreo, DEMO de fábrica y DEMO **privadas** propias. Autoriza o revoca soporte. |
| **Invitado** | Sin cuenta, desde el catálogo | 5 minutos con **una** unidad en exhibición, en exclusiva; sin VELOCIDAD ni DEMO; paro automático al terminar o al perder la señal. |
| **ESP8266** | Clave propia de su unidad (`X-Device-Key`) | Escuchar las órdenes de **su** unidad; marca la unidad como conectada. |

## 2. Cumplimiento de los requisitos del enunciado

| Requisito | Cómo se cumplió | Dónde |
|---|---|---|
| Diagnóstico antes de cambiar | Inventario de esquema, diagrama de relaciones, riesgos R1–R9, matriz existe/reutiliza/modifica/crea | `ADMINISTRACION_PLAN.md` |
| Respaldo y migraciones versionadas, sin cambios destructivos | V000–V010 con script de reversión cada una; snapshot de RDS antes de aplicar; huellas MD5 idénticas antes y después; probado UP→DOWN→UP | `sql/migraciones/` |
| Sin reversión transaccional prometida | La guía explica el *commit* implícito del DDL y usa el snapshot como red de seguridad | `APLICAR_EN_RDS.md` |
| Acceso a datos solo por procedimientos | 41 SP nuevos; `api_iot` solo con EXECUTE (sin SELECT directo) | `V009`, `app/core/database.py` |
| RBAC + autorización por recurso en REST **y** WSS | Cada ruta y cada WebSocket se autoriza sobre la unidad concreta; los WebSocket abiertos se revalidan cada 15 s | `app/services/acceso_service.py`, `SEGURIDAD.md` |
| Modelos vs. unidades físicas; clientes y asignaciones | Modelos con capacidades → unidades con número de serie → asignación con historial de propietarios | Administración web |
| Editor de DEMO | DEMO privadas con límites por capacidad (duración máx., 50 pasos, 20 por unidad) | `MIS_VEHICULOS.md` |
| Sesiones de invitado exclusivas y temporales | Índice único en RDS (reserva exclusiva), 5 min, DETENER al vencer, paro por inactividad | `INVITADOS.md` |
| Bitácora | Inicios de sesión (también fallidos), cambios de administración, soporte, invitados, rechazos; sin secretos | `GET /admin/auditoria` |
| Dashboard | 12 indicadores reales | Administración → Panel |
| No publicar secretos | `.env` fuera de Git; contraseñas con Argon2id; tokens y claves solo como SHA-256; clave del ESP fuera del código | `SEGURIDAD.md`, `FIRMWARE_CLAVE.md` |
| Etapas con pruebas antes de avanzar | 9 etapas, cada una probada en una copia MySQL 8 de RDS antes de desplegar | Sección 4 |

## 3. Etapas

| # | Etapa | Resultado |
|---|---|---|
| 1 | Diagnóstico y plan | `ADMINISTRACION_PLAN.md` |
| 2 | Migraciones de RDS (respaldo, V000–V010) | Aplicadas en RDS; huellas idénticas; 62 SP |
| 3 | Usuario `api_iot` con solo EXECUTE | La API dejó de usar `admin` |
| 4 | Sesiones, RBAC, autorización por unidad, tickets WSS, bitácora | API 4.3.0 |
| 5 | Pantalla de Administración | `docs/admin.html` |
| 6 | Inicio de sesión en la app, Mis vehículos, soporte, editor de DEMO | `docs/index.html` |
| 7 | Invitados (catálogo, 5 min, paro automático) | `…/carro_IoT/#invitado` |
| 8 | Firmware con clave propia y estado «Vehículo en línea» | `firmware/excavadora_wss/` |
| 9 | Modo final (`MODO_LEGADO=0`), verificación en producción y documentación | Este documento |

## 4. Pruebas automatizadas (copia MySQL 8 con las migraciones; Chrome con Playwright)

Todas las suites se ejecutaron sobre una base limpia en el **modo final**, salvo la parte de la
etapa 4 que comprueba el modo de transición.

| Suite | Qué cubre | Resultado |
|---|---|---|
| `prueba_sp_nuevos.py` | 41 procedimientos como `api_iot` (solo EXECUTE) | 49/49 |
| `pruebas_43.py` | Sesiones, RBAC, unidades, soporte, reasignación, WSS, invitados, dispositivo, baja lógica, bitácora | 97/97 (transición) + 6/6 (modo final) |
| `pruebas_demos.py` | DEMO de fábrica y privadas: propiedad, privacidad, límites, baja lógica | 30/30 |
| `pruebas_invitado.py` | Paro por inactividad, fin de sesión | 11/11 |
| `pruebas_dispositivo.py` | Clave del ESP, conectado/desconectado, clave regenerada, reinicio | 13/13 |
| `prueba_admin_web.py` | Pantalla de Administración completa, XSS, celular | 32/32 |
| `prueba_etapa6_web.py` | Acceso, Mis vehículos, control con ticket, editor de DEMO, pérdida de acceso en vivo | 31/31 |
| `prueba_invitado_web.py` | Catálogo, control de invitado, reloj, vencimiento, terminar | 25/25 |
| `prueba_control_web8.py` | App de Control (con sesión) | 64/64 |
| `prueba_monitoreo8.py` | App de Monitoreo | 40/40 |
| Migraciones | UP, verificación, DOWN, UP; con *Safe Updates* activo | Estructura y datos idénticos |

Además, `scripts/verificar_produccion.py` (solo lectura) comprueba el servidor real; en la copia
local da 18/18.

## 5. Verificación en producción (la ejecuta la alumna)

```powershell
.venv\Scripts\python scripts\verificar_produccion.py
```

Comprueba:
- que sin sesión todo se rechaza (401 / 4401);
- que la clave compartida y una clave de dispositivo falsa no sirven;
- que el catálogo de invitado es público y no expone compradores;
- que el inicio de sesión de administrador, el panel, el ticket WSS de un solo uso y la bitácora
  funcionan;
- que el ESP8266 está **en línea con su clave**;
- que el token queda inválido al cerrar sesión.

Imprime `Resultado: N/N`: esa salida es la evidencia principal.

## 6. Evidencias sugeridas (capturas)

1. Salida de `verificar_produccion.py` con todas las verificaciones correctas.
2. Administración → Panel con indicadores.
3. Administración → Unidades → EXC-0002, sin mostrar la clave.
4. App con **● Vehículo en línea** y la excavadora moviéndose.
5. Pestaña DEMO con una DEMO privada y sus pasos.
6. Catálogo de invitado y control de invitado con la cuenta regresiva.
7. Administración → Bitácora.
8. Monitor Serie del ESP8266 con `[WSS] CONECTADO` y la clave **enmascarada**.

> No incluyas en capturas: contraseñas, tokens (`ses_…`, `inv_…`), la clave del ESP (`dev_…`)
> completa, ni el contenido del `.env`.

## 7. Seguridad operativa realizada

- La contraseña de `admin` de RDS y la de `api_iot` se **cambiaron** después de aparecer en capturas.
- `.env.example` se revisó para que no contenga secretos.
- La API usa `api_iot` (solo EXECUTE); `admin` de RDS solo se usa en Workbench para migraciones.
- Las claves compartidas `API_KEY_OPERADOR` / `API_KEY_ADMIN` dejan de usarse con `MODO_LEGADO=0`
  y se eliminan del `.env` del servidor.

## 8. Limitaciones conocidas y mejoras posibles

- **Certificado TLS en el ESP8266:** la conexión WSS va cifrada, pero el firmware no verifica el
  certificado del servidor. Esa es la configuración por omisión de la biblioteca cuando no se le
  da una CA. Mejora: `beginSslWithCA` con la raíz ISRG Root X1 de Let's Encrypt.
- **Confirmación física:** el servidor sabe si el ESP8266 está conectado, pero el firmware no
  confirma cada orden ejecutada.
- **Un solo proceso de la API:** el límite de intentos, los tickets WSS y el paro por inactividad
  viven en memoria. Es correcto con 1 worker, como el despliegue actual; con varios habría que
  moverlos a un almacén compartido.
- **Compilación del firmware:** en el entorno de desarrollo se verificó con `g++` y bibliotecas
  simuladas. La compilación real se hace en Arduino IDE al cargarlo en la placa.
- Las pruebas usaron MySQL 8.0.46 (RDS usa 8.4.11). Las migraciones se aplicaron después en RDS
  y se verificaron con `V010` y el inventario.

## 9. Volver temporalmente al modo de transición

Si algo falla después de apagar el modo de transición: en el `.env` del servidor pon
`MODO_LEGADO=1` y define `API_KEY_OPERADOR` / `API_KEY_ADMIN`, y reinicia la API. Todo lo demás
sigue funcionando igual.
