# ADR 0034 — Videos largos, hechos capítulo por capítulo

- Fecha: 2026-11-30
- Estado: aceptada (pedido del operador; plan aprobado el 2026-11-30)
- Cierra la parte 2 del ADR 0033. Amplía el 0029 (oficinas), el 0030 (formas), el 0031 (aporte) y el 0032 (primero el guion).

## Contexto

El operador quiere sumar **un video largo por semana** para YouTube: 5 a 8 minutos, solo horizontal, contado en 3 o 4 capítulos, cada uno con su pregunta. Puede leerlo con su voz (ADR 0033, parte 1).

Todo el estudio está pensado para ~2 minutos (`docs/PROGRESS.md`, «Dónde está atado a ~2 minutos»): los schemas (10 a 26 escenas), los controles (1.300 a 1.950 caracteres), un dossier de 20 a 30 hechos, una sola llamada a la IA que mira 60 imágenes, una sola toma de voz, dos formatos y colas de 15 a 45 minutos.

Multiplicar todo por cuatro y hacerlo en una sola llamada no sirve. La IA rinde peor con pedidos gigantes, un error en una escena obliga a rehacer las 50, una pausa por el límite de Claude pierde lo hecho y cada llamada choca con su tiempo máximo.

## Decisión

### 1. Corto o largo, al crear el video

- `videos.length`: `short` (por defecto, lo de hoy) o `long`. Se elige en «Nuevo video» y no cambia después. Migración `0038`, que solo agrega la columna.
- **El corto no cambia en nada.** Sus tests de hoy lo controlan.
- El corto conserva sus límites aunque los schemas guardados crezcan para el largo (escenas, hechos del dossier y del guion): lo que se le pide a la IA del corto es igual que antes y `checkScript` controla las 10 a 26 escenas.

### 2. Qué es un largo

| | Corto | Largo |
|---|---|---|
| Formatos | Short 9:16 + normal 16:9 | **Solo 16:9** |
| Capítulos | — | **3 o 4**, cada uno con título y pregunta |
| Narración | 1.300–1.950 caracteres | **4.500–7.000** (≈ 5 a 8 min) |
| Escenas | 10–26 | 30–72 en total; **10–18 por capítulo**, con 1.100–2.100 caracteres cada uno (con 3 capítulos, 1.500–2.100; con 4, 1.125–1.750: así el total siempre cae entre 4.500 y 7.000) |
| Formas de contar (0030) | Sí | **No** (los capítulos con su pregunta ya le dan la estructura) |
| Aporte (0031) | 1 o 2 escenas | 2 a 4 escenas, **como mucho una por capítulo** |
| Voz | Una toma | **Una toma por capítulo** (IA) o **una grabación por capítulo** (propia) |
| Paquete | `short/` y `normal/` | Solo `normal/` |

- El guion sigue siendo **una sola lista de escenas**, con un campo más: `chapters` (`title`, `question` y `start`, la escena donde empieza). Así el render, el escritorio, la Verificación y la voz siguen leyendo el mismo documento `script`. Las escenas de un capítulo van de su `start` al `start` del siguiente.
- `question` y `takeaway` siguen siendo del video entero; cada capítulo contesta **su** pregunta, que es un paso para contestar la del video.
- Un largo no tiene `form`. La rotación de formas (`recentScriptForms`) mira solo los cortos: un largo sin forma no puede contar como «cronología».

### 3. Las oficinas trabajan por capítulo

Las etapas, la máquina de estados y las dos aprobaciones (guion y video) son las mismas. Lo que cambia es que cada oficina con IA hace **un pedido por capítulo** en vez de uno solo:

1. **Investigación.** Primero arma un **índice**: el resumen del tema y las 3 o 4 preguntas de los capítulos, con una búsqueda web corta. Después investiga **cada pregunta por separado** (como el dossier de un corto: 15 a 30 hechos con su fuente) y le pasa a cada una lo que ya juntaron las anteriores, para que no repita. El código junta los dossiers en uno: renumera los hechos y las citas (`F1`…`F120`, `C1`…`C40`) y anota en `dossier.chapters` qué hechos son de cada capítulo.
2. **Fuentes.** Igual que hoy, sobre el dossier entero: baja cada página una vez.
3. **Guion.** Un pedido por capítulo. Cada uno recibe el índice, los hechos de **su** capítulo (y el resumen del resto) y el texto de los capítulos ya escritos, para encadenar. El código controla cada capítulo (escenas, largo, números del dossier, palabras de enganche) y le pide corregir solo ese. Al final controla el video entero (largo total, gráficos, aporte, la última escena termina en pregunta).
4. **Imágenes.** Busca, cura, baja y asigna **por capítulo**. Las imágenes que ya usó un capítulo no las vuelve a ofrecer en los siguientes: no se repiten en todo el video mientras alcancen.
5. **Verificación.** Las dos miradas (hechos y cuadros) por capítulo. Los cuadros, **solo en 16:9**.
6. **Locución.** Un pedido a ElevenLabs por capítulo (la entonación no se corta dentro de un capítulo, y ningún pedido se acerca al límite de caracteres por pedido). Con la voz propia, Whisper escucha cada grabación por separado.
7. **Render.** Un solo formato, con un **cartel de capítulo** (número y título) sobre los primeros segundos de la primera escena de cada capítulo. No suma tiempo.
8. **Publicación.** La IA propone título, gancho, hashtags y miniatura, como hoy. **Los capítulos de la descripción los pone el código** a partir de los del guion (el primero en 0:00). Una descripción y una miniatura 16:9.

### 4. Lo hecho no se pierde

Cada capítulo terminado se guarda en `media/videos/<id>/long/` (`<oficina>-<n>.json`) junto con una **huella de lo que recibió** (los textos, los hechos, las candidatas). Si la oficina se corta (límite de Claude, un error, el reinicio del worker), al volver sigue desde el último capítulo guardado. Si la entrada de un capítulo no cambió, no se pide de nuevo.

Es la misma idea que los cuadros de cada escena, que se nombran por su contenido (`frames.ts`).

### 5. Devoluciones

Usan las mismas transiciones que el corto. Devolver el guion con una nota hace que Guion reescriba **todos** los capítulos con esa nota a la vista y con el pedido de mantener lo que estaba bien. Los capítulos que salen iguales no vuelven a buscar imágenes ni a verificarse, gracias a la huella. Elegir en el escritorio qué capítulo rehacer queda para después.

### 6. La voz

- **IA:** la huella es por capítulo. Si una devolución cambia un capítulo, se paga solo ese (~1 crédito por carácter: 4.500 a 7.000 por largo, de 30.000 por mes).
- **Propia:** el recuadro «Tu voz» pide **una grabación por capítulo** (`own/c<n>/…`). Se usa la voz propia solo si están **todas** las grabaciones y cada una pasa el control (60 % reconocido, ninguna escena muda). Si hay algunas y no todas, el guion no se puede aprobar hasta subir las que faltan o sacarlas. Mezclar dos voces en un video no tiene sentido. Alinear por capítulo además mantiene chica la subsecuencia común (cuadrática, `Uint16Array`).

### 7. El escritorio

- Guion: las escenas agrupadas por capítulo (título y pregunta arriba de cada grupo) y los cuadros solo en 16:9.
- Video: un reproductor, una miniatura, una descripción. La descarga trae solo `normal/`.

### 8. Tiempos de las colas

Suben a lo que necesita un largo: Investigación, Guion e Imágenes hasta 2 horas, Fuentes 1 hora y Render 1,5 horas. pg-boss no cambia una cola que ya existe (`createQueue` no hace nada si está): el `video-worker` aplica las opciones del código en cada arranque (`updateQueue`). Un trabajo colgado de un corto se nota más tarde; a cambio, un reintento de un largo sigue desde el último capítulo guardado.

## Instrucciones del guionista largo (resumen; el texto va en `prompts.ts`)

- Escribís **un capítulo** de un documental de 5 a 8 minutos. Recibís el índice (la pregunta del video y la de cada capítulo), los hechos de tu capítulo y el texto de los capítulos anteriores.
- **El capítulo contesta su pregunta y nada más.** Cada escena tiene que servir para contestarla. Si una escena se puede sacar sin que la respuesta se pierda, sobra. Con el Vasa (2026-11-30) se vio que, sin esta regla, el guion se va de la pregunta (escenas 11 y 16–19).
- La primera escena del capítulo plantea la pregunta, con un gancho concreto; la última deja la respuesta dicha y, si no es el último capítulo, abre la pregunta del siguiente. El último capítulo cierra el video: la respuesta a la pregunta del video y una pregunta al espectador.
- Lo mismo que el corto: las 2 o 3 ideas desarrolladas, el porqué y cómo lo sabemos, los números solo del dossier, el `shot` de cada escena, los gráficos y el voseo.
- Ritmo de video horizontal largo: escenas de 70 a 130 caracteres; una idea puede ocupar 4 a 6 escenas.

## Alternativas descartadas

- **Un solo pedido con todo el video:** pedidos de más de 15 minutos, un error que obliga a rehacer las 50 escenas y la IA mirando más de 150 imágenes a la vez.
- **Un largo como varios cortos pegados:** cada capítulo sería un video entero, con su gancho y su cierre, y el todo no se entendería.
- **Formas de contar en el largo:** combinarlas con los capítulos complica los controles y el beneficio es poco. Se puede sumar después (p. ej., un capítulo de «contraste»).

## Consecuencias

- **Gasto de Claude:** unas 3 veces un corto (~USD 6 a 8 equivalentes, que con la suscripción no se pagan). Un largo puede tocar el límite de la suscripción y pausarse: retoma solo, desde el último capítulo guardado.
- **Tiempo:** estimado, 1,5 a 2,5 horas hasta el escritorio del guion (la mayor parte, Imágenes: Commons limita el ritmo). El render de 8 minutos en 16:9 lleva ~18 minutos (estimado con lo medido en la fábrica); la memoria se mide en la prueba real.
- Las ideas de «Proponer ideas» siguen pensadas para un corto. El índice decide las preguntas del largo.
- Queda para después: el Short que invita a ver el largo, elegir qué capítulo rehacer y las formas de contar por capítulo.
