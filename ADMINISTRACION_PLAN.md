# Práctica 4.3 — Administración IoT · Etapa 1 (diagnóstico) y Etapa 2 (diseño propuesto)

> Estado: **propuesta para revisión**. Nada de lo descrito aquí se ha aplicado todavía a RDS, al
> servidor EC2 ni a GitHub Pages. Las rutas y tablas NUEVAS son *sugeridas*; las EXISTENTES fueron
> verificadas en el código del repositorio y en `vehiculo_iot_rds.sql`.

---

## 1. Diagnóstico de la solución actual (4.1 Control + 4.2 Monitoreo)

### 1.1 Base de datos (`vehiculo_iot`, verificado en el DDL)

| Tabla | PK | Restricciones relevantes | Uso actual |
|---|---|---|---|
| `vehiculos` | `id_vehiculo` | — | unidad física que usan Control, Monitoreo y WSS |
| `comandos` | `id_comando` | UNIQUE (`id_vehiculo`,`codigo`), UNIQUE (`id_vehiculo`,`nombre`); FK→vehiculos **CASCADE** | catálogo por unidad |
| `estado_vehiculo` | `id_estado` | UNIQUE `id_vehiculo`; FK→vehiculos **CASCADE**; FK→comandos SET NULL | último estado |
| `historial_comandos` | `id_historial` | FK→vehiculos **CASCADE**; FK→comandos SET NULL | movimientos individuales |
| `demos` | `id_demo` | FK→vehiculos **CASCADE** | demos por unidad |
| `demo_movimientos` | `id_demo_movimiento` | UNIQUE (`id_demo`,`orden`); FK→demos CASCADE; FK→comandos **RESTRICT** | pasos ordenados |

21 procedimientos almacenados (vehículos 5, comandos 4, estado 2, historial 2, demos 4, movimientos 4).
El usuario de la API (`api_iot`) solo tiene `EXECUTE`.

### 1.2 Backend FastAPI (verificado en `app/`)

| Grupo | Rutas existentes | Autenticación actual |
|---|---|---|
| Sistema | `GET /`, `GET /salud` | pública |
| Vehículos | `GET /vehiculos`, `GET /vehiculos/{id}`, `GET /vehiculos/{id}/resumen`, `POST /vehiculos`, `POST …/actualizar`, `POST …/eliminar` | GET públicos; POST con `X-API-Key` (operador/admin) |
| Comandos | `GET/POST /vehiculos/{id}/comandos`, `POST …/{id_comando}/actualizar`, `…/eliminar` | ídem |
| Estado | `GET /vehiculos/{id}/estado`, `POST /vehiculos/{id}/movimientos`, `POST …/estado/conexion` | ídem |
| Historial | `GET /vehiculos/{id}/historial` (máx. 10) | pública |
| DEMO | `GET/POST /vehiculos/{id}/demos`, `GET …/ejecucion`, `POST …/cancelar`, `POST …/{id_demo}/iniciar`, `…/actualizar`, `…/eliminar`, CRUD de movimientos | ídem |
| WSS | `/ws/vehiculos/{id}` | **ninguna** |

### 1.3 Frontend (GitHub Pages, `docs/`)

Vistas `#control` y `#monitoreo`, servicios compartidos (una sesión WSS, salud, actividad), clave de
operador escrita por la persona en `sessionStorage`. `VEHICLE_ID` fijo (`2`) en `config.js`.

### 1.4 Riesgos y fallas previas detectadas

| # | Hallazgo | Impacto en 4.3 |
|---|---|---|
| R1 | **Borrado en cascada:** `POST /vehiculos/{id}/eliminar` llama a `sp_eliminar_vehiculo` y las FK `CASCADE` borran historial, estado, comandos y demos | viola "conservar historial"; se reemplaza por **baja lógica** y se bloquea el borrado físico |
| R2 | **WSS sin autenticación:** cualquiera puede escuchar `/ws/vehiculos/{id}` cambiando el número | fuga de datos entre compradores (BOLA); se requiere boleto de acceso por usuario y unidad |
| R3 | **GET públicos** de vehículos, estado, historial y demos | un comprador vería unidades ajenas; deben exigir sesión y propiedad |
| R4 | **Clave `X-API-Key` compartida** (operador/admin), sin identidad de persona | no permite roles por usuario ni auditoría; se sustituye por inicio de sesión |
| R5 | El ESP8266 escucha el WSS sin credencial | al proteger el WSS hay que dar una credencial propia al dispositivo (actualizar firmware) |
| R6 | `VEHICLE_ID` fijo en el frontend | "Mis vehículos" requiere cambiar de unidad en tiempo de ejecución (y de canal WSS) |
| R7 | Fechas sin zona horaria en la API (UTC implícito) | ya resuelto en el frontend; se mantiene el contrato |
| R8 | `vehiculo_iot_rds.sql` tiene `*/ ;DELIMITER ;;` en la línea 154 | el respaldo debe hacerse con una herramienta (snapshot/mysqldump), no con ese archivo |
| R9 | Una sola instancia de uvicorn con estado en memoria (WSS, DEMO) | se mantiene; las reservas de invitado se guardan en RDS para no perderse al reiniciar |

### 1.5 Matriz EXISTE / SE REUTILIZA / SE MODIFICA / SE CREA

| Elemento | Decisión | Detalle |
|---|---|---|
| `vehiculos` | **SE MODIFICA** | pasa a ser la UNIDAD física: + modelo, número de serie único, estado comercial, propietario, baja lógica. **`id_vehiculo` no cambia** (lo usan Control, WSS y el firmware) |
| `comandos` | SE REUTILIZA | sigue siendo el catálogo habilitado por unidad; se valida contra las capacidades del modelo |
| `estado_vehiculo`, `historial_comandos` | SE REUTILIZAN | sin cambios de estructura; el historial existente se conserva |
| `demos` | **SE MODIFICA** | + tipo (FÁBRICA/PRIVADA), propietario, baja lógica |
| `demo_movimientos` | SE REUTILIZA | ya tiene orden, duración y pausa |
| 21 SP | SE REUTILIZAN | no se cambian nombres ni parámetros; se AGREGAN SP nuevos |
| `usuarios`, `sesiones`, `modelos`, `modelo_capacidades`, `asignaciones`, `soporte_autorizaciones`, `sesiones_invitado`, `auditoria` | **SE CREAN** | ver §2 |
| Endpoints actuales | SE MODIFICAN | mismas rutas y respuestas; se añade autorización por rol + unidad |
| `POST /vehiculos/{id}/eliminar` | SE MODIFICA | ya no borra: hace baja lógica (estado INACTIVO) |
| WSS `/ws/vehiculos/{id}` | SE MODIFICA | exige boleto (`?ticket=`) de un solo uso ligado a usuario y unidad |
| Frontend Control/Monitoreo | SE MODIFICAN (mínimo) | la unidad activa deja de ser fija; inicio de sesión en lugar de la clave de operador |
| Vista Administración, catálogo público, prueba de invitado, editor de demos | **SE CREAN** | tercer módulo del mismo sitio |

---

## 2. Diseño de datos propuesto

### 2.1 Diagrama entidad-relación

```mermaid
erDiagram
    usuarios ||--o{ sesiones : "inicia"
    usuarios ||--o{ vehiculos : "es propietario de"
    usuarios ||--o{ asignaciones : "recibe"
    usuarios ||--o{ demos : "crea (privadas)"
    usuarios ||--o{ soporte_autorizaciones : "otorga"
    usuarios ||--o{ auditoria : "actor"
    modelos ||--o{ vehiculos : "clasifica"
    modelos ||--o{ modelo_capacidades : "define"
    vehiculos ||--o{ comandos : "habilita"
    vehiculos ||--|| estado_vehiculo : "último estado"
    vehiculos ||--o{ historial_comandos : "registra"
    vehiculos ||--o{ demos : "ejecuta"
    vehiculos ||--o{ asignaciones : "historial de dueños"
    vehiculos ||--o{ sesiones_invitado : "se reserva"
    vehiculos ||--o{ soporte_autorizaciones : "permite soporte"
    demos ||--o{ demo_movimientos : "pasos ordenados"
    comandos ||--o{ demo_movimientos : "usado en"

    usuarios { int id_usuario PK
               varchar email UK
               varchar nombre
               varchar password_hash
               varchar rol "ADMIN|USUARIO"
               bool activo
               datetime eliminado_en }
    sesiones { int id_sesion PK
               char token_hash UK
               int id_usuario FK
               datetime expira_en
               datetime revocada_en }
    modelos { int id_modelo PK
              varchar nombre UK
              varchar descripcion
              varchar imagen
              bool activo }
    modelo_capacidades { int id_modelo PK,FK
                         int codigo PK
                         varchar nombre
                         varchar tipo "MANTENER|PULSO|PARO"
                         int duracion_max_ms
                         bool permitido_invitado }
    vehiculos { int id_vehiculo PK "sin cambio"
                int id_modelo FK "nuevo"
                varchar numero_serie UK "nuevo"
                varchar estado_comercial "nuevo"
                int id_propietario FK "nuevo"
                varchar dispositivo_clave_hash "nuevo"
                datetime eliminado_en "nuevo" }
    asignaciones { int id_asignacion PK
                   int id_vehiculo FK
                   int id_usuario FK
                   int asignado_por FK
                   datetime inicio
                   datetime fin }
    soporte_autorizaciones { int id PK
                             int id_vehiculo FK
                             int id_propietario FK
                             datetime expira_en
                             datetime revocada_en }
    sesiones_invitado { int id_sesion PK
                        char token_hash UK
                        int id_vehiculo FK
                        datetime expira_en
                        datetime finalizada_en
                        int reserva_activa UK "generada" }
    demos { int id_demo PK
            int id_vehiculo FK
            varchar tipo "FABRICA|PRIVADA (nuevo)"
            int id_propietario FK "nuevo"
            datetime eliminado_en "nuevo" }
    auditoria { bigint id_auditoria PK
                datetime fecha
                int id_actor FK
                varchar accion
                varchar recurso
                varchar id_recurso
                varchar resultado
                json detalle }
```

### 2.2 Reglas clave

- **Modelo ≠ unidad.** `modelos` es el producto comercial (p. ej. *Excavadora IoT*); `vehiculos` es la
  unidad física con `numero_serie` único y el mismo `id_vehiculo` de siempre.
- **Estado comercial:** `DISPONIBLE`, `ASIGNADO`, `EXHIBICION`, `INACTIVO` (CHECK; MySQL ≥ 8.0.16 lo aplica).
- **Propiedad:** `vehiculos.id_propietario` es el dueño vigente; `asignaciones` guarda la historia
  (inicio/fin). Reasignar cierra la fila anterior, abre otra, **revoca** el soporte vigente y audita.
- **Capacidades:** `modelo_capacidades` define qué códigos admite el hardware del modelo, su tipo, la
  duración máxima y si un invitado puede usarlo. Un comando de una unidad o un paso de demo que no esté
  en las capacidades de su modelo se rechaza (422).
- **Baja lógica:** `eliminado_en` / estado `INACTIVO`; el borrado físico de unidades con historial se
  bloquea en el backend (las FK `CASCADE` existentes no se modifican para no romper los SP).
- **Reserva exclusiva de invitado:** columna generada
  `reserva_activa = CASE WHEN finalizada_en IS NULL THEN id_vehiculo END` con índice `UNIQUE`: MySQL
  impide dos sesiones activas sobre la misma unidad aunque lleguen al mismo tiempo.
- **Sesiones de usuario:** tokens opacos aleatorios; en RDS solo se guarda su hash SHA-256, con
  expiración y revocación (logout inmediato). Contraseñas con Argon2/bcrypt.
- **Auditoría:** actor, rol, acción, recurso, resultado y detalle sin contraseñas ni tokens.

### 2.3 Migraciones versionadas (a generar en la Etapa 2, tras aprobar este diseño)

| Archivo | Contenido | Reversión (`*_down.sql`, solo pruebas) |
|---|---|---|
| `V001__usuarios_sesiones.sql` | `usuarios`, `sesiones` | DROP de ambas (no hay datos previos) |
| `V002__modelos_capacidades.sql` | `modelos`, `modelo_capacidades` | DROP |
| `V003__vehiculos_unidades.sql` | ALTER `vehiculos` (+5 columnas NULL/DEFAULT, UNIQUE, FK, CHECK) | ALTER … DROP COLUMN |
| `V004__migrar_unidades_existentes.sql` | crea el modelo *Excavadora IoT*, liga las unidades actuales, genera `numero_serie` | UPDATE a NULL |
| `V005__asignaciones_soporte.sql` | `asignaciones`, `soporte_autorizaciones` | DROP |
| `V006__demos_tipo_propietario.sql` | ALTER `demos` (tipo, propietario, baja lógica) | DROP COLUMN |
| `V007__sesiones_invitado.sql` | tabla con reserva exclusiva | DROP |
| `V008__auditoria.sql` | tabla e índices | DROP |
| `V009__procedimientos_nuevos.sql` | SP nuevos (los 21 existentes no se tocan) | DROP PROCEDURE |
| `V010__verificacion.sql` | conteos, FK huérfanas, SP existentes = 21 + nuevos | — |

Procedimiento: **snapshot de RDS** + exportación de esquema y datos → aplicar en una **copia local** →
comparar conteos de las 6 tablas originales antes/después y probar las rutas de Control y Monitoreo →
aplicar en RDS. Como el DDL de MySQL hace *commit* implícito, no se confía en ROLLBACK: la recuperación
real es el snapshot.

---

## 3. Contratos: API actual → función nueva

| Necesidad | Reutiliza | Nuevo (ruta sugerida) |
|---|---|---|
| Iniciar/cerrar sesión, quién soy | — | `POST /auth/login`, `POST /auth/logout`, `GET /auth/yo` |
| Boleto WSS | `/ws/vehiculos/{id}` | `POST /auth/ws-ticket` (un uso, 60 s) |
| Catálogo público | — | `GET /catalogo/modelos`, `GET /catalogo/exhibicion` |
| Modelos y capacidades | — | `GET/POST /admin/modelos`, `PATCH /admin/modelos/{id}`, `PUT /admin/modelos/{id}/capacidades` |
| Unidades | `sp_crear_vehiculo`, `sp_actualizar_vehiculo`, comandos | `GET/POST /admin/unidades` (filtros, paginación), `PATCH /admin/unidades/{id}`, `POST …/baja` |
| Clientes | — | `GET/POST /admin/clientes`, `PATCH /admin/clientes/{id}` |
| Asignaciones | — | `PUT /admin/unidades/{id}/propietario`, `GET …/asignaciones` |
| Dashboard | — | `GET /admin/dashboard` (conteos reales) |
| Auditoría | — | `GET /admin/auditoria` |
| Mis vehículos | `GET /vehiculos/{id}`… | `GET /mis-vehiculos`; `POST/DELETE /mis-vehiculos/{id}/soporte` |
| Control / estado / historial | rutas actuales | se agrega autorización (propietario, soporte vigente o invitado con reserva) |
| Editor de demos | demos y movimientos actuales | `PUT /vehiculos/{id}/demos/{id_demo}/pasos` (reemplaza la secuencia en una transacción) |
| Invitado | `POST /movimientos` | `POST /invitado/sesiones`, `GET/DELETE /invitado/sesiones/actual` |

**Matriz de permisos**

| Acción | Admin | Usuario (dueño) | Usuario (ajeno) | Invitado |
|---|---|---|---|---|
| Inventario, clientes, asignaciones, auditoría | ✅ | 403 | 403 | 401 |
| Ver/operar unidad vendida | solo con soporte vigente | ✅ | 404 | 401/403 |
| Demos de fábrica | crear/editar | ver/ejecutar en su unidad | — | ejecutar en exhibición (si se permite) |
| Demos privadas | — | crear/editar/ejecutar | 404 | — |
| Unidad de exhibición | ✅ | — | — | con reserva vigente y comandos permitidos |
| WSS de una unidad | igual que "ver" | ✅ | rechazo (4403) | solo la reservada |

---

## 4. Plan por etapas (no se avanza si fallan las pruebas)

| Etapa | Entregable | Prueba de aceptación | Quién |
|---|---|---|---|
| 2 | Scripts V001–V010 + prueba en copia local | conteos iguales, 21 SP intactos, Control/Monitoreo pasan regresión | Claude + tú (snapshot) |
| 3 | Aplicar en RDS | `V010` sin errores; Swagger anterior funciona | tú (Workbench) |
| 4 | Sesiones, roles, autorización por unidad en REST y WSS | 401/403/404 en pruebas cruzadas | Claude; tú despliegas |
| 5 | Vista Administración: dashboard, unidades, modelos, clientes, asignaciones, auditoría | CRUD real persistido | Claude |
| 6 | Mis vehículos + editor de demos | demo guardada, recuperada y ejecutada; DETENER prioritario | Claude |
| 7 | Catálogo público y prueba de invitado | exclusividad, caducidad con DETENER automático | Claude |
| 8 | Firmware con credencial de dispositivo | ESP8266 vuelve a recibir eventos | Claude; tú cargas |
| 9 | Regresión 4.1/4.2, pruebas negativas, publicación, README | P01–P17 | ambos |

---

## 5. Dudas técnicas a confirmar antes de la Etapa 2

1. **Credencial del ESP8266** al proteger el WSS (R5).
2. **Acceso a datos nuevos:** procedimientos almacenados nuevos (mantiene `api_iot` con solo `EXECUTE`)
   o consultas parametrizadas (requiere `SELECT/INSERT/UPDATE` sobre tablas nuevas).
3. **Estado comercial inicial** de la excavadora actual (unidad 2): `EXHIBICION` (para invitados) o
   `ASIGNADO` a una cuenta de comprador de prueba.
4. **Respaldo:** snapshot manual de RDS desde la consola (recomendado) y/o exportación con Workbench.
5. **Duración y comandos de la prueba de invitado** (p. ej. 3 minutos; sin `VELOCIDAD`).
