# ADR 0037 — Edición de video con material propio

- Fecha: 2026-12-08 · ampliada el 2026-12-09 (editor de video), el 2026-12-14 (videos a cámara) y el 2026-12-23 (texto detrás de la persona)
- Estado: **aprobada** (2026-12-09)
- Amplía el ADR 0029 (RAdev Studio hasta acá solo **crea** videos).

## Contexto

El operador (y un amigo suyo) quieren editar material propio: subir videos, fotos y audio, explicar qué quieren y recibir el video armado. La prueba `spikes/video-edit` (aviso de una casa, 25 s) mostró que con Remotion y ffmpeg el resultado gusta. Dejar que `claude -p` arme el plan solo mostró sus límites: dijo que se veían cosas que no se ven (un quincho, una parrilla) y dio por hecha una acción que no estaba en el tramo. Un segundo control marcó parte de esos errores, no todos.

El 2026-12-09 el operador pidió además **un editor como CapCut, con lo esencial**: que la IA arme sola el primer corte y que después se pueda cambiar todo a mano, filtros incluidos.

## Decisión

### Flujo
1. **Subir** el material y **explicar** qué se quiere (texto libre) más los **datos** (precio, comodidades, contacto).
2. La IA arma **el primer corte** (el plan) y un control marca sus dudas, **a la vista del operador**; no se corrige solo.
3. El corte se abre en el **editor**: se reproduce en vivo en el navegador, sin renderizar nada. El operador lo cambia a mano o le pide cambios a la IA, las veces que quiera.
4. Con el texto bien, **«Generar voz»** (recién ahí se paga). Se sigue editando con la voz puesta.
5. **«Exportar»**: render en el servidor. Mirar el video y aprobarlo, volver al editor o pedirle una corrección a la IA. Aprobar y descargar.

### El editor
- **El reproductor de Remotion** (`@remotion/player`) dibuja el video en la página a partir del plan, con la **misma composición** que renderiza el worker: lo que se ve es lo que sale. La web no renderiza (regla 5): el reproductor corre en el navegador del operador.
- El **plan es el proyecto**: lo escribe la IA, lo cambia el editor y lo renderiza el worker. Cada cambio guardado es una versión nueva (deshacer entre sesiones = volver a una versión).
- **Lo esencial** (aprobado por el operador el 2026-12-09):

| Grupo | Qué incluye |
|---|---|
| Línea de tiempo | ordenar arrastrando, recortar inicio y fin, dividir, borrar, duplicar, deshacer y rehacer |
| Encuadre | mover el recorte (horizontal en vertical y al revés), zoom lento en fotos, velocidad de 0,5× a 2× |
| Textos | agregar, editar, mover, estilos de la marca, cuándo aparecen y desaparecen |
| Subtítulos | automáticos palabra por palabra: los tiempos de ElevenLabs o, con audio propio, el Whisper que ya usa el estudio |
| Filtros y color | presets (cálido, frío, vívido, B&N, cine) más brillo, contraste y saturación, como filtros CSS (Remotion renderiza en Chrome: salen iguales) |
| Transiciones | corte, fundido, deslizar, zoom |
| Audio | volumen de la música, la voz y el sonido original; la música baja sola cuando habla la voz |
| Cierre | logo y placa final |

- **En la PC.** En el celular: mirar, aprobar y pedirle cambios a la IA.
- **Guardar con botón** (aprobado el 2026-12-09, E4): deshacer y rehacer en memoria, y cada «Guardar» deja una versión. Lo que el código encuentra mal en el plan (un número que no está en los datos, un largo fuera de 10–90 s) se muestra y no frena el guardado; frena «Exportar».
- **La marca en los textos** (aprobado el 2026-12-09): el color de acento en E4; la tipografía en E5.
- **Transiciones sin mover nada** (E5): la escena anterior sigue medio segundo debajo de la que entra, así ninguna escena cambia de lugar ni de largo y la voz no se desfasa. La música baja sola en las escenas con relato. Sin logo subido, la placa final usa el de la marca.
- **Mientras no hay voz**, el relato se muestra como texto. La voz se rehace solo si cambió lo que se dice (`needsNewVoice`).
- **La voz manda en el largo de las escenas que hablan** (aprobado el 2026-12-09, E6): al generarla, la escena donde no entra su relato se alarga sola hasta la última palabra más un respiro (si a la toma no le queda material, empieza antes). Las más largas no cambian. Cada parte de la voz suena desde el comienzo de su escena.
- **Exportar** (E7, 2026-12-09): el render usa la misma composición y las mismas props que el reproductor, con las copias de 1920 px; sin música subida suena la hecha por código, como en la prueba de la casa. Un render a la vez en el servidor, compartido con los documentales. Si el control del plan o de la voz encuentra algo, no se exporta.
- **Subtítulos como la prueba de la casa** (aprobado el 2026-12-09, E6): grupos de hasta 3 palabras, blancos, la que se dice en el color de la marca, en el tercio de abajo; se apagan, se suben o bajan y cambian de tamaño. No van sobre la placa final.
- **Si la voz falla** (sin créditos de ElevenLabs), se vuelve al editor y se sigue; la voz, cuando haya créditos.

### Reglas
- Los datos salen solo de lo que cargó el operador (regla 9), también en lo que se escribe a mano en el editor.
- Algo sin toma **puede aparecer como cartel** sobre otra imagen. La voz y los textos **nunca** dicen que se está viendo.
- Nada se paga sin pedirlo: la voz con «Generar voz», el render con «Exportar».
- El plan se valida con Zod y el código controla que cada tramo exista en su archivo (regla 4), en cada versión: la de la IA y la del editor.

### Alcance de la primera versión
- **Videos por tomas** (como la casa). A cámara (con transcripción, cortes y subtítulos) es la segunda versión; el amigo puede esperarla.
- Vertical u horizontal, de 10 a 90 s.
- Se sube: videos, fotos, logo, música y un audio de voz. La voz es una de tres: de ElevenLabs, el audio subido o ninguna. Sin música subida, una generada por código.
- Fotos JPG, PNG o WebP. Una HEIC se rechaza con el aviso de exportarla como JPG (Safari ya la convierte al subir desde el iPhone).
- Marca opcional: colores, tipografía y logo salen de la marca (regla 6); sin marca, un estilo neutro.
- En el panel: botón «Editar mi material» dentro de Videos, sin sección nueva en el menú. **Reemplazado por el ADR 0042 (2026-12-16):** «Editar mi material» es una pestaña del espacio Estudio.

### Dónde vive
- **Tablas aparte** de las de creación: `edits` (pedido, marca, formato, etapa), `edit_assets` (archivo, tipo, duración, medidas, cuadros) y `edit_documents` (plan, control, voz, render, versionados). La tabla `videos` tiene etapas propias de los documentales y mezclarlas complicaría las dos.
- **Máquina de estados** propia en `core`: `uploading → preparing → planning → editing ⇄ voicing → rendering → in_review → approved` (y `archived`). Desde el editor se vuelve a la IA (`planning`) o a subir material; desde la revisión, al editor.
- **Subida por partes** (8 MB cada una, reintento por parte): un archivo de 500 MB nunca entra entero en la memoria de la web.
- El worker deja de cada video **dos copias en una pasada** (colores normales si viene en HDR, H.264, 30 cuadros): una para el render (1920 px) y una liviana para el editor (1280 px, un cuadro clave cada medio segundo para que salte rápido), más cuadros chicos para la IA y las miniaturas.
- El material de una edición se sirve **solo con la sesión del operador** (es material de otros, como el del amigo).
- Los trabajos son colas nuevas del `video-worker`. La web solo guarda archivos y encola (regla 5). **Un render a la vez** (el servidor tiene 2 núcleos).
- **IA:** tareas `edit.plan` y `edit.check` en Ruteo de IA, con `claude -p` fuera del repo (regla 7). Su consumo queda en `generation_runs` con la edición (`edit_id`), como el de los videos.

### Archivos
- En `media/edits/<id>/`, **fuera del backup** (como `media/videos/`).
- Hasta 500 MB por archivo y 2 GB por edición. Al servidor le quedan 74 GB libres (2026-12-09).
- Los **originales se borran 7 días después de aprobar**, con aviso en el panel. El video final queda.
- **Aviso de espacio:** cuando al servidor le quedan **menos de 15 GB libres**, el panel lo avisa y recomienda borrar archivos viejos o sin uso de `media/`. No borra nada solo.
- Espacio medido el 2026-12-09: 74 GB libres de 96 (~50 GB útiles dejando margen). Las dos copias de cada video (render y editor) ocupan ~1,6 veces el original (medido con la casa: 183 MB de originales, 287 MB de copias), así que una edición ocupa ~2,6 veces lo subido: ~19 ediciones de 1 GB a la vez, ~9 en el peor caso (2 GB).
- **«Descartar» borra todo el material de la edición en el acto** (con confirmación), para liberar el disco.

## Segunda versión: videos a cámara (aprobada el 2026-12-14)

Una persona habla a cámara y el video sale de lo que dijo. **El texto manda**: se corta eligiendo frases, no buscando segundos.

1. Se sube la grabación (con errores, repeticiones y pausas) y, si hay, tomas de apoyo.
2. **Whisper** la transcribe con el tiempo de cada palabra (gratis, en el `video-worker`) y ffmpeg marca los silencios.
3. **La IA elige frases** de la transcripción: saca silencios, arranques fallidos y repeticiones, y se queda con la mejor toma. Devuelve tramos de palabras que existen; no escribe ni reescribe lo que se dice, y el código lo controla (reglas 4 y 9).
4. **El código corta** en el silencio más cercano al borde de la frase, para no comerse palabras.
5. Se abre en el editor: voz original, subtítulos palabra por palabra con los tiempos de la transcripción, gancho arriba y placa final.
6. El operador corrige **desde el texto**: sacar o recuperar una frase.

Alcance: **una sola persona** (sin entrevistas), hasta 90 s de video final, en el mismo módulo y con las mismas etapas. Las tomas de apoyo tapan la imagen mientras la voz sigue: las ubica la IA según lo que se dice y el operador las mueve. En los cortes sobre la misma toma, un acercamiento leve disimula el salto.

**La imagen sigue a la palabra** (pedido del operador, 2026-12-14: «si dice se tiñe, mostrar la pintura»): la IA primero anota qué muestra cada segundo de las tomas de apoyo y después elige, para cada palabra o acción, la que muestra eso mismo o un paso del mismo proceso. Si no hay ninguna, se queda la persona. El video lleva además música y efectos hechos por código, el sonido real de las tomas, carteles en las enumeraciones y la palabra fuerte destacada en los subtítulos.

Etapas:
- **C0** Prueba con una grabación real, fuera del sistema (`spikes/video-camera`): qué tan bien oye Whisper el habla rioplatense, los «eh» y las repeticiones. *(Hecha el 2026-12-14: alcanza, con el modelo `large-v3-turbo` y los tiempos por alineación (DTW); con `small` y los tiempos comunes, no. Resultados en `spikes/video-camera/README.md`.)*
- **C1** Elegir «A cámara» al crear, y la transcripción. *(Programada el 2026-12-14. El tipo no cambia después de crear; la grabación va en su propia zona, una sola, y el resto son tomas de apoyo.)*
- **C2** El corte por frases con la IA y sus controles.
- **C3** Subtítulos y panel de transcripción en el editor. *(Programada el 2026-12-15. Decidido por el operador: sin segunda escucha del corte por ahora, las palabras mal oídas se corrigen a mano desde el panel; el gancho arriba y la placa final pasan a C4.)*
- **C4** Tomas de apoyo y acercamientos, y lo que va encima del video: carteles, gancho arriba, placa final, música, efectos y exportar. *(Decidido por el operador el 2026-12-15: en tres partes, C4a la imagen, C4b gancho, carteles y placa final, C4c música, efectos, sonido y exportar; los gráficos animados quedan para después de C4; la cara se marca a mano; la música de los videos a cámara es la de C0, salvo que el operador suba una. C4a, C4b y C4c programadas el 2026-12-15.)*
- **C5** Prueba completa.
  - *(Ampliado el 2026-12-23: los carteles van arriba solo si no tocan la cabeza; si no, debajo del mentón, sobre los subtítulos.)*
- **C6** Gráficos animados, los de la tercera versión de C0 que quedaron para después de C4. *(Aprobada por el operador el 2026-12-17, en tres partes: C6a pasos que se tildan a medida que los nombra; C6b comparación, dos tarjetas con foto y un «≠»; C6c círculo a mano sobre algo que se ve en una toma. La IA los elige en el mismo pedido del corte, el código los controla y los dibuja con Remotion, cada uno con su efecto, y se cambian desde la transcripción. Decidido: **pasos o carteles, nunca los dos sobre las mismas palabras** (carteles si cuenta en voz alta, pasos si nombra partes o acciones seguidas); la foto de cada tarjeta sale del catálogo de tomas; el círculo queda quieto, solo sobre fotos o tomas quietas, y el operador lo corrige tocando la toma. C6a, C6b y C6c programadas el 2026-12-17. En C6c, como la IA del corte no ve las tomas, un pedido chico aparte le muestra el cuadro de la toma en esa palabra y pregunta dónde está lo que se marca; si no lo encuentra, el círculo queda sin lugar y no se dibuja hasta que el operador lo marque.)*

## Consecuencias
- Es lo más grande del módulo de video: el editor se hace en varias etapas, y cada una deja algo que se puede usar.
- Un video puede pedir varias vueltas de plan. Medido con 6 tomas: plan ~USD 0,15 de lista y control ~USD 0,05-0,12, de la suscripción (en el sistema, el 2026-12-09: 94 s las dos pasadas). Editar a mano no gasta nada.
- Después de borrar los originales, esa edición ya no se puede volver a renderizar ni editar.
- La calidad depende del material: la IA no puede mostrar lo que no se grabó.

## Texto detrás de la persona (2026-12-23)
Estaba afuera; el operador lo aprobó al ver un video de referencia, si la prueba del recorte salía bien. `spikes/text-behind`: con **MODNet** (gratis, Apache 2.0, corre en CPU) el pelo y las manos quedan bien. Se recortan solo los segundos con palabra, en el `video-worker`. En el servidor (ARM) tarda 1,03 s por cuadro: ~1 minuto por cada palabra de 2 s. Las demás máscaras siguen afuera.

**C7, programada el 2026-12-23** (plan aprobado por el operador): la IA elige hasta 6 palabras gigantes en el mismo pedido del corte, tal cual se dicen; el texto del comienzo va con el mismo estilo; la cámara se abre mientras hay una; se recorta al exportar y, si falla, la palabra queda adelante. En el editor se ven adelante, con el aviso: verlas detrás en vivo obligaría a recortar con cada cambio.

## Pantalla partida (C8, 2026-12-23)
Aprobada por el operador, del mismo video de referencia: una toma puede ir en una parte del cuadro con la persona a la vista en la otra, en vez de taparla. La IA lo elige toma por toma y el operador lo cambia con un botón. No es una capa libre: son dos partes fijas por formato.

## Estilo sobrio (C9, 2026-12-23)
Aprobado por el operador, del mismo video de referencia. Una edición a cámara tiene dos estilos: «Con movimiento» (el de siempre, por defecto) y «Sobrio». Lo elige el operador, no la IA, y no se guarda en la marca: para eso haría falta una migración, y todavía no se sabe si lo va a usar siempre.

## Varias grabaciones (C10, 2026-12-23)
Aprobada por el operador, del mismo video de referencia (una parte sentado, otra parado). Una edición a cámara admite hasta 4 grabaciones, que van en el video en el orden en que se subieron. No se intercalan: la IA elige qué queda de cada una, sin volver a una anterior, para mantener la regla de no cambiar el orden de lo que se dijo. Se descartó unirlas en un solo archivo: obligaría a recortarlas a una misma medida y a rehacerlo cada vez que se suma una.

## Queda afuera
Varias capas de video encima, keyframes, pantalla verde, máscaras, stickers y efectos especiales; publicar solo en redes; instalaciones para otros clientes (se decide después).

## Etapas
- **E1** Máquina de estados, tablas y schemas del plan. *(Hecha el 2026-12-09; E2 ajusta las etapas al editor.)*
- **E2** Crear una edición, subir material por partes y prepararlo en el worker.
- **E3** Primer corte con IA y control; el reproductor en el panel.
- **E4** Editor básico: línea de tiempo, encuadre, velocidad y textos.
- **E5** Filtros, transiciones y audio.
- **E6** Voz y subtítulos. *(Programada el 2026-12-09.)*
- **E7** Exportar, revisar, descargar y borrar originales. *(Programada el 2026-12-09.)*
- **E8** Prueba real con otro material, distinto al de la casa. *(Hecha el 2026-12-09, con material libre de Wikimedia Commons.)*
