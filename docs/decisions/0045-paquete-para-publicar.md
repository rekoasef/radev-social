# ADR 0045 — Paquete para publicar una edición

- Fecha: 2026-12-23
- Estado: **aceptada** (el operador aprobó el plan el 2026-12-23).

## Contexto
Al aprobar una edición (ADR 0037) solo se bajaba el MP4. El título, la descripción, los hashtags y la portada había que hacerlos aparte, en cada red.

## Decisión
- **Cuándo:** con la edición **aprobada**, en la sección «Para publicar» (a cámara y por tomas). Se pide con un botón: no gasta IA sola.
- **El texto:** título (hasta 70 letras), descripción y de 3 a 6 hashtags, uno solo para todas las redes. Lo escribe el `video-worker` (trabajo y tarea de IA `edit.publish`) con lo que **quedó** dicho en el corte, el pedido, los datos y la voz de la marca, y las guías de «Título y descripción». Se edita a mano, se piden cambios con una nota y se copia.
- **Los números (regla 9):** solo los del video, el pedido, los datos y los documentos de **precios y casos** de la marca. Si la IA inventa uno se le pide corregirlo una vez; si insiste, no se guarda. A mano, el panel avisa.
- **La portada:** el operador elige el momento sobre el video exportado. El worker dibuja ese cuadro con la misma composición (`cover`), **sin subtítulos, carteles ni cierre**, y el título encima, con el color y la tipografía de la marca. El texto es el título, nunca otro (mismo criterio que las miniaturas, 2026-12-16). En vertical queda dentro del recorte 3:4 de los perfiles. *(2026-12-23: en los videos a cámara va en las dos letras del video, ADR 0047; por tomas, o con «La de la marca», sigue igual.)*
- **La descarga:** un ZIP con el video, `portada.jpg` y `texto.txt`. Sin portada también se puede bajar.
- Un documento `publish` con versiones; el pedido en curso (uno por vez) y su error, en `edits.publish_request`. Si cambia el corte o el título, el panel avisa que el texto o la portada quedaron viejos.

## Alternativas descartadas
- **Sacar el cuadro del MP4:** trae los subtítulos y los carteles quemados debajo del título.
- **Un texto por red:** más para revisar; el operador pega el mismo.
- **Publicar solo desde acá:** queda afuera, como en el ADR 0037.

## Consecuencias
- Migración `0051`, que solo agrega la columna y amplía tres controles. La ruta de IA la agrega el seed.
- La portada necesita las copias del material: 7 días después de aprobar se borran y ya no se puede rehacer (la hecha queda, en `render/`).
