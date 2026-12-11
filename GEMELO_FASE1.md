# Gemelo digital · Fase 1: modelo y cinemática (YIGONG YG 258C)

Estado: **borrador para revisión**. No se pasa a la fase 2 (visor integrado en Control, WSS y REAL) hasta
que la geometría, la jerarquía, los pivotes y las articulaciones se validen contra el vehículo físico.
**El modo REAL queda bloqueado**: casi todas las medidas son estimadas y las velocidades son supuestas.

## Datos recibidos
- Ficha del fabricante (una foto en perspectiva): largo 29 cm, alto 27.5 cm, ancho 10.5 cm, orugas de 16 cm.
- Firmware actual: cada movimiento individual dura 1000 ms y se apaga solo; DETENER y la pérdida de
  conexión apagan todo (`DURACION_INDIVIDUAL_MS`, `todoApagado`).
- Eventos WSS: `movimiento_individual` indica **aceptación** del servidor. No hay telemetría ni
  confirmación de ejecución → en REAL la pose será **estimada**.

## Faltan (bloquean REAL)
1. Seis fotos del vehículo real con regla visible (frente, atrás, izquierda, derecha, arriba, abajo).
2. Medidas reales (ver tabla; la página de revisión permite capturarlas y calcula la desviación).
3. Qué articula `SUBIR_BRAZO` / `BAJAR_BRAZO` en tu unidad (¿solo el brazo principal?), recorridos y topes.
4. Velocidades medidas con seguridad (orugas levantadas), por comando de 1 s.

## Archivos (nuevos; no se modificó ningún archivo existente de Control)
```
docs/gemelo-revision.html        Página de revisión: 6 vistas ortográficas, foto superpuesta, articulaciones, tabla
docs/css/gemelo.css
docs/js/gemelo/medidas.js        Medidas en mm con su fuente (fabricante / estimada / supuesto)
docs/js/gemelo/cinematica.js     Pura: jerarquía, articulaciones, límites, pistones, orugas, diferencial, estado
docs/js/gemelo/modelo.js         Grupos Three.js con nombres estables, PBR, escala real (m), pivotes en pasadores
docs/js/gemelo/visor.js          Renderizador, luces, sombras, suelo, cámaras, pantalla completa, delta acotado
docs/js/gemelo/revision.js       Lógica de la página de revisión (todo local, sin API)
docs/vendor/three/               Three.js 0.187.0 (MIT) servido desde el propio sitio
tests_web/gemelo-*.test.mjs      Pruebas unitarias (node --test)
```

## Jerarquía y pivotes
```
raiz (posición x, z y rumbo del vehículo)
└─ chasis
   ├─ orugaIzquierda (z = −39.5 mm)  ├─ orugaDerecha (z = +39.5 mm)   eslabones animados por separado
   └─ plataforma (eje y, a 42 mm del suelo)          giroCabina
      ├─ cabina (izquierda adelante) ├─ cubierta (tapa gris levantada)
      ├─ pistonBrazo (base en plataforma → ancla en brazoPrincipal)
      └─ brazoPrincipal (pasador x 40, y 100, z 8 mm; eje z)
         ├─ pistonAntebrazo (base en brazoPrincipal → ancla en brazoSecundario)
         └─ brazoSecundario (pasador x 182, y 240; eje z)
            ├─ pistonCucharon (simplificado, sin biela)
            └─ cucharon (pasador x 192, y 110; eje z)
```
Ejes del vehículo: x adelante, y arriba, z a la derecha. Origen: centro de las orugas a nivel del suelo.

## Articulaciones (pose de la foto = 0°; límites SUPUESTOS)

| Articulación | Eje | Límites | Signo |
|---|---|---|---|
| giroCabina | y | sin tope (por confirmar) | + = cabina hacia la izquierda |
| brazoPrincipal | z | −38° a +10° | + = sube |
| brazoSecundario | z | −35° a +45° | + = se extiende hacia adelante |
| cucharon | z | −50° a +70° | + = abre (punta hacia adelante) |

Además de los límites, una restricción evita que la punta o el pasador del cucharón atraviesen el
suelo o la plataforma/cabina: el movimiento se detiene en el tope (p. ej. bajar el brazo desde la pose de
la foto se detiene antes de tocar el suelo).

## Tabla de movimientos (1 s por comando, como el firmware) — velocidades SUPUESTAS

| Comando | Efecto en el gemelo | Valor supuesto | Real (por medir) |
|---|---|---|---|
| ADELANTE / ATRAS | ambas orugas igual | ± 50 mm | |
| GIRAR_IZQUIERDA / DERECHA | orugas en sentido contrario, giro sobre su eje | ± 45° | |
| GIRAR_CABINA_IZQUIERDA / DERECHA | plataforma | ± 30° | |
| SUBIR_BRAZO / BAJAR_BRAZO | brazo principal | ± 20° | |
| LUZ, sonido, VELOCIDAD | sin movimiento | — | |

## Medidas y desviaciones (modelo vs fabricante)

| Medida | Fabricante | Modelo | Desviación |
|---|---|---|---|
| Largo total | 290 mm | 289.0 mm | −1.0 mm (−0.3 %) |
| Alto total | 275 mm | 275.2 mm | +0.2 mm (+0.1 %) |
| Ancho total | 105 mm | 105.0 mm | 0 mm |
| Largo de oruga | 160 mm | 160 mm | 0 mm |

Para cuadrar el largo total se ajustaron dos medidas estimadas (pasadores del antebrazo y del cucharón).
El resto (orugas, chasis, plataforma, cabina, brazos, cucharón, pistones) son **estimaciones de una sola
foto en perspectiva** (± 10–15 mm) y la página de revisión las lista con su fuente para corregirlas.

Simplificaciones declaradas: sin mangueras ni rótulos; pistón del cucharón directo (la biela real se
modelará con fotos); un solo pistón visible por articulación.

## Pruebas ejecutadas
- `node --test "tests_web/**/*.test.mjs"` → **25 de 25**: fuentes de medidas, jerarquía, pose 0 = foto,
  eslabones rígidos, signos, límites, pistones dentro de su carrera en todo el rango, suelo y cuerpo,
  oruga continua y cerrada, avance, duración exacta sin deriva con distintos pasos, delta acotado, giro
  diferencial, rumbo sin deriva tras 8 giros, cabina normalizada, DETENER y reemplazo, tope con el suelo,
  medidas del modelo vs fabricante (≤ 1 %), jerarquía real en Three.js, pivotes en los pasadores
  (posición mundial = cinemática), pistones del modelo = cinemática, giro de cabina, orugas independientes, PBR.
- Página de revisión en Chrome sin interfaz: carga sin errores de consola ni de CSP; vistas, comandos
  locales, tope con el suelo y tabla de desviaciones funcionan. Los FPS medidos ahí (≈ 16) son de
  render por software y **no** representan un equipo real; mídelos en tu PC y en tu teléfono.

## Cómo revisarlo
1. Sube los archivos y abre `https://kayden-star178.github.io/carro_IoT/gemelo-revision.html`.
2. Elige una vista (por ejemplo «Izquierda»), carga tu foto de ese lado y ajusta opacidad y escala hasta
   que la regla de la foto coincida con la cuadrícula (cada celda = 5 cm).
3. Anota dónde no coincide (pasadores, alturas, largo de brazos) y escribe tus medidas en la tabla.
4. Pulsa «Copiar tabla» y mándamela con las fotos.

## Ajuste con fotos de la unidad real (11/12/2026)

Se tomaron 5 fotos de la excavadora: dos laterales, frente, arriba y perspectiva. Las fotos no tienen regla.

**Escala.** Se usaron el largo de oruga (160 mm) y el ancho exterior (105 mm) del fabricante. Las dos fotos laterales coinciden entre sí en ±5 mm. La incertidumbre estimada es de ±8–12 mm.

| Medida | Modelo | Fotos |
|---|---|---|
| Largo en reposo | 341 mm | ≈350 mm |
| Alto en reposo | 247 mm | ≈245 mm |
| Ancho | 105.2 mm | 105 mm (fabricante) |

El 290 × 275 mm de la ficha del producto corresponde a otra pose (desconocida). Queda registrado, pero ya no se usa para ajustar el modelo.

**Cambios de apariencia**
- Brazo y antebrazo amarillos.
- Cabina blanca con rejilla protectora gris.
- Capó gris del motor, cerrado; se quitó la tapa levantada, que no existe en la unidad.
- Franja azul y rejilla en los costados, y pasamanos.
- Bastidor de orugas gris con ventanas.
- Pistones gris oscuro.
- Cucharón gris metálico con 5 dientes.

**Cambios de geometría**
- Brazo más alto y con mayor alcance: el pivote, el codo y los pasadores se midieron en las fotos.
- Plano de giro a 58 mm.
- Orugas de 44 mm de alto.

**Límites supuestos ampliados**
- Brazo principal: −55..10°, para que el cucharón alcance el suelo.
- Antebrazo: −60..45°.

Con este brazo largo, el cucharón no alcanza la plataforma dentro de los límites. El detector de choque se mantiene para poses forzadas.

**Pendiente.** Los límites y las velocidades siguen siendo supuestos hasta medirlos con el vehículo en marcha.
