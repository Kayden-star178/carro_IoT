# Aplicar las migraciones de la práctica 4.3 en RDS

> **Léelo completo antes de empezar.** Estos scripts cambian la estructura de
> `vehiculo_iot` en RDS. MySQL confirma cada `CREATE`/`ALTER` en el momento
> (*commit* implícito), así que **no existe una reversión transaccional
> automática**. La red de seguridad es el **snapshot** del paso 1; los scripts
> `_down` son un apoyo probado, no un sustituto del respaldo.

## Qué hacen (y qué NO hacen)

| Script | Cambio | ¿Toca datos existentes? |
|---|---|---|
| `V000` | Tabla `schema_migraciones` (registro de versiones) | No |
| `V001` | Tablas `usuarios` y `sesiones` (sin crear cuentas) | No |
| `V002` | Tablas `modelos` y `modelo_capacidades` | No |
| `V003` | Agrega columnas **nuevas** a `vehiculos` (modelo, serie, estado comercial, propietario, clave del dispositivo, baja lógica) | No: solo agrega columnas con valor por omisión |
| `V004` | Crea el modelo "Excavadora IoT" con sus 13 capacidades y liga tu unidad 2 (`EXC-0002`, en **Exhibición**) | Solo llena las columnas nuevas de `vehiculos` |
| `V005` | Tablas `asignaciones` y `soporte_autorizaciones` | No |
| `V006` | Agrega `tipo` (FABRICA/PRIVADA), propietario y baja lógica a `demos` | No: tus demos quedan como FABRICA |
| `V007` | Tabla `sesiones_invitado` (reserva exclusiva de 5 min) | No |
| `V008` | Tabla `auditoria` | No |
| `V009` | 41 procedimientos **nuevos** | No: los 21 originales no se modifican |
| `V010` | Verificación de solo lectura | No |

**No se borra ni renombra ninguna tabla, columna, fila ni procedimiento
existente.** Tu API actual, la app de Control y la de Monitoreo siguen
funcionando igual con la base migrada (probado: 70/70 y 40/40).

## Requisitos

- MySQL **8.0.16 o superior** (usa `CHECK` y valores por omisión con expresión).
  Lo confirmas en el paso 2 con `00_inventario.sql`.
- Conectarte en Workbench con el **usuario administrador de RDS** (el maestro),
  **no** con `api_iot`: `api_iot` solo tiene `EXECUTE` y así debe seguir.
- Tu IP permitida en el Security Group de RDS (la regla "Mi IP" que ya agregaste).
- Hazlo cuando nadie esté controlando la excavadora.

## Paso 1 · Snapshot de RDS (respaldo principal)

1. Consola de AWS → **RDS** → **Databases** → selecciona `instancia-rds-iot`.
2. **Actions → Take snapshot**.
3. Nombre: `antes-practica-4-3`.
4. Espera a que el estado diga **Available** (RDS → Snapshots). **No continúes antes.**

> Restaurar un snapshot **crea una instancia nueva** (no sobrescribe la actual).
> Si algún día lo usas, cambias `DB_HOST` en el `.env` del servidor al endpoint
> de la instancia restaurada y reinicias la API.

**Respaldo adicional (opcional):** Workbench → *Server → Data Export* →
`vehiculo_iot`, marca *Dump Stored Procedures and Functions* → *Export to
Self-Contained File*. Ojo: el export de Workbench que me compartiste traía un
`DELIMITER` pegado en la línea 154 (`*/ ;DELIMITER ;;`); si alguna vez lo
reimportas, separa esa línea primero. Por eso el snapshot es el respaldo
principal.

## Paso 2 · Inventario ANTES

1. En Workbench, conectado a **RDS** (verifica el nombre de la conexión arriba).
2. *File → Open SQL Script* → `00_inventario.sql` → ejecuta todo (rayo ⚡).
3. Guarda el resultado: clic derecho en cada pestaña de resultados → *Export*
   o captura de pantalla. Lo importante es la tabla **tabla / filas / huella**.
4. Comprueba que `version_mysql` sea 8.0.16 o mayor y que haya **21** procedimientos.

## Paso 3 · Aplicar en orden

Abre y ejecuta **uno por uno, completo (⚡)**, en este orden:

```
V000__control_migraciones.sql
V001__usuarios_sesiones.sql
V002__modelos_capacidades.sql
V003__vehiculos_unidades.sql
V004__migrar_unidades_existentes.sql
V005__asignaciones_soporte.sql
V006__demos_tipo_propietario.sql
V007__sesiones_invitado.sql
V008__auditoria.sql
V009__procedimientos_nuevos.sql
```

- **No** ejecutes los archivos `_down`.
- Después de cada uno revisa el panel **Output**: todas las filas deben tener
  palomita verde. Si aparece **una X roja: detente**. No ejecutes el siguiente
  ni intentes corregirlo a mano; mándame captura del mensaje.
- Si por error ejecutas dos veces el mismo script, no pasa nada: los que crean
  tablas usan `IF NOT EXISTS`, y `V003`/`V006` son rechazados por MySQL
  (`Duplicate ...`) **sin cambiar nada** (probado).

## Paso 4 · Verificar DESPUÉS

1. Ejecuta `V010__verificacion.sql`. Debe mostrar:
   - mismas filas que en el paso 2 para las 6 tablas originales;
   - `sp_originales` = **21** y `sp_nuevos` = **41**;
   - todas las revisiones de huérfanos en **0**;
   - tu unidad 2 con `EXC-0002`, modelo 1 y `EXHIBICION`;
   - 10 versiones en `schema_migraciones` (V000 a V009).
2. Ejecuta otra vez `00_inventario.sql` y compara con el paso 2: **las 6
   huellas deben ser idénticas**. Si una cambió, avísame antes de seguir.
3. Confirma que `api_iot` alcanza los procedimientos nuevos:
   ```sql
   SHOW GRANTS FOR 'api_iot'@'%';
   ```
   Debe decir `GRANT EXECUTE ON vehiculo_iot.* ...`. Al ser sobre toda la base,
   ya cubre los 41 nuevos. No le des más permisos.
4. Abre `https://carro-iot-ketzenia.duckdns.org/salud` → `{"api":"ok","rds":"ok"}`,
   y prueba un movimiento desde la app de Control.

## Si algo sale mal

| Situación | Qué hacer |
|---|---|
| Un script marcó error a la mitad | Detente y mándame la captura. Parte de ese script pudo quedar aplicado (commit implícito), así que **no** improvises un `_down`. |
| La API o la app dejaron de funcionar | Revisa primero `/salud`. Si RDS responde pero algo falla, mándame el error. |
| Hay que volver al estado anterior | **Opción segura:** restaurar el snapshot `antes-practica-4-3` (instancia nueva) y apuntar `DB_HOST` a ella. **Opción con scripts:** ejecutar los `_down` en orden inverso (V009 → V000); los probé en la copia local y dejan datos, columnas, restricciones, índices y los 21 procedimientos **idénticos** al original, pero solo funcionan limpio si todas las migraciones se aplicaron completas. |

## Cómo se probó (copia local, nunca en tu RDS)

- MySQL 8.0.46 cargado con tu dump de RDS más `datos_excavadora.sql`.
- UP V000→V009: sin errores; las huellas MD5 de las 6 tablas originales,
  idénticas antes y después.
- 49 pruebas funcionales de los procedimientos nuevos ejecutadas **como
  `api_iot` (solo EXECUTE)**: usuarios, sesiones, unidades, asignación y
  reasignación, soporte, reserva exclusiva de invitado y su caducidad, demos,
  auditoría, dashboard y baja lógica que conserva el historial. Todas pasan.
- Regresión de la API y las apps contra la base migrada: Control 70/70,
  Monitoreo 40/40, sin errores de consola.
- DOWN V009→V000: estructura y datos idénticos al original; luego UP de nuevo, sin errores.
- Repetido con *Safe Updates* activado (como Workbench).

Las etapas siguientes (inicio de sesión, permisos por rol en REST y WSS,
administración, invitados, firmware con clave por unidad) **no empiezan hasta
que confirmes** que aplicaste y verificaste estas migraciones.
