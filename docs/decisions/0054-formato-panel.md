# ADR 0054 — Formato «Panel»: gráficos arriba y la persona recortada por delante

- Fecha: 2026-12-30
- Estado: **aceptada** (2026-12-30). El operador aprobó la muestra y pidió hacerlo entero. P2 a P6 programadas el mismo día; falta que vea un video completo.
- Amplía el ADR 0053 (D5, gráficos diseñados por la IA) y usa el recorte de la persona del ADR 0037 (C7) y la pantalla partida (C8).

## Contexto
El operador comparó «eje radev» (versión 9) con un video de referencia editado con Claude (TikTok, 64 s) y quiere ese nivel. Los dos se miraron cuadro por cuadro:

| | Referencia | «eje radev» v9 |
|---|---|---|
| Tiempo con un gráfico que explica | unos 52 de 64 s | 0 de 41 s |
| Dónde va lo que se muestra | un panel claro arriba, fijo, con la persona recortada por delante | textos sueltos sobre la imagen |
| Estructura | «Paso 1, 2, 3» siempre a la vista | ninguna |
| Colores y letras | un acento, crema y negro; una letra principal | un acento, dos letras que cambian según el texto |
| Subtítulos | ninguno mientras hay panel: el panel dice lo importante | todo el tiempo |
| Cierre | «Comenta: EDITAR» sobre la persona | placa negra con una frase |

Con más efectos sobre el formato actual no se llega: falta un lugar fijo donde explicar.

## Decisión propuesta
1. **Un formato más, no un reemplazo.** El plan lleva `layout`: `talk` (lo de hoy, y todas las ediciones hechas) o `panel`. Lo elige la IA según si el video explica algo; el operador lo puede pedir o cambiar.
2. **El cuadro (9:16).** Arriba, el panel ocupa cerca del 35% del alto. Abajo, la persona; su cabeza pasa por delante del borde del panel. La cámara queda quieta mientras hay panel. En 16:9 queda para después.
3. **Tres momentos.** Comienzo a pantalla completa (3 a 5 s, con el gancho), desarrollo con panel, y cierre a pantalla completa con el llamado a la acción. Puede volver a pantalla completa en un remate, como la referencia.
4. **El panel son escenas.** Cada una explica una idea, dura de 2,5 a 8 s y está atada a palabras, como todo el corte. Al cambiar de escena, el fondo queda y cambia el contenido: el panel nunca se ve vacío.
5. **La IA elige bloques hechos por código y les pone el contenido.** Primera tanda, sacada de la referencia: título con palabra fuerte, tarjetas con ícono que se van sumando, lista numerada, pasos unidos por una flecha, ventana de programa, celular con una captura, abanico de fotos y comparación. Si ninguno sirve, se usa el diseñador de formas de D5. Motivo: los bloques salen siempre prolijos y rápido; el diseño libre tarda varios minutos por gráfico y sale irregular cuando el encargo está cargado (ADR 0053).
6. **Capítulos.** Un cartel chico y fijo («Paso 1») cuando la charla tiene partes.
7. **Los subtítulos se apagan con el panel** si la escena ya muestra lo que se dice; si no, quedan abajo.
8. **Cierre con llamado a la acción** sobre la persona, en lugar de la placa negra. El texto sale de lo que se dice o de la marca. Si no hay, la IA lo pregunta: no lo inventa.
9. **Las reglas de siempre:** datos y no código, Zod, solo palabras dichas o escritas por el cliente, ningún número inventado, colores y letras de la marca. Las pantallas de un producto son capturas reales: no se redibuja su interfaz.

## El recorte de la persona
Es la parte cara. Hoy se recorta solo mientras hay un texto detrás, y se repite en cada chequeo y en cada exportación. Con panel hay que recortar casi todo el video.
**Medido el 2026-12-30 en la PC de la fábrica:** 290 cuadros en 243 s (0,84 s por cuadro). Un video de 40 s con panel todo el tiempo serían unos 17 minutos, y hoy se pagarían en cada chequeo y en cada exportación.
- **Se guarda por cuadro de la grabación** y se reutiliza: se hace una vez por edición y después solo lo que cambie.
- **Solo hace falta la franja que cruza el borde del panel:** el resto de la persona es la imagen normal.
- **Medir antes de seguir:** tiempo en el servidor, espacio en disco y calidad del borde en pelo y manos. Si tarda demasiado, recortar a 15 cuadros por segundo.
- **El editor también lo necesita**, porque sin recorte el panel taparía la cabeza. Mientras no esté listo, muestra el panel más arriba y lo avisa.

## El chequeo
- La oficina de imagen recibe **secuencias** (6 cuadros seguidos de cada entrada y de cada cambio), no solo cuadros sueltos.
- Lista de control sacada de la referencia: ¿se entiende sin sonido?, ¿cada cosa entra cuando se la nombra?, ¿un solo acento?, ¿algo tapa la cara?, ¿hay más de 4 s sin que cambie nada?
- Un pedido se da por cumplido si **se nota**: para la luz, el código compara la imagen antes y después.

## Etapas
De a una, y cada una termina con una muestra que aprueba el operador.
- **P1. Muestra:** 8 a 10 segundos con panel, recorte y dos bloques, armados a mano sobre `IMG_9931.MOV`. Mide el recorte. Si no convence, se frena acá.
- **P2. El formato:** `layout`, escenas, capítulos y recorte guardado, en el video exportado y en el editor.
- **P3. Los bloques** de la primera tanda.
- **P4. La IA lo decide:** instrucciones, controles y chequeo por secuencias.
- **P5. Comienzo y cierre:** gancho y llamado a la acción.
- **P6. Corregir a mano:** las escenas en la línea de tiempo.

### Resultado de la P1 (2026-12-30)
`spikes/panel` (9,4 s, a mano). Lo aprendido:
- **El recorte iba un cuadro atrasado, también en el producto:** al buscar un punto, ffmpeg repetía el primer cuadro. Dejaba una sombra del fondo detrás de lo que se movía. Arreglado en `framesArgs` (`-fps_mode passthrough`), con test.
- **Tiempo:** 246 cuadros en 221 s con dos procesos (0,9 s por cuadro): repartir no ayuda, cada uno ya usa varios núcleos. Falta medir en el servidor.
- **Espacio:** 10 MB por 246 máscaras, unos 50 MB para 40 s.
- **Borde:** bien en pelo y manos. Falla si hay un objeto oscuro pegado al pelo (el centro del ventilador queda como un copete).
- **Nada aparece antes de nombrarlo**, ni siquiera apagado. Mientras tanto se queda la escena anterior.
- **La imagen baja junto con el panel:** si baja antes, arriba se ve negro.
- La cabeza se sigue con las caras ya detectadas; la cámara no queda quieta, acompaña.

### Resultado de P2 a P6 (2026-12-30)
- **`panel` en lugar de `layout`:** el plan lleva las escenas, o null. Un campo menos que se pueda contradecir con otro.
- **Bloques:** `title`, `cards`, `list`, `flow`, `compare`, `show` (en foto, ventana o celular) y `photos`. Quedó afuera el diseñador de formas de D5 dentro del panel: sigue sobre la imagen.
- **Mostrar lo que se dice** (`demos`): si nombra filtros o la luz, la imagen lo hace.
- **Con el panel puesto no hay nada más:** el código saca lo que la IA haya puesto en esas palabras, en vez de devolverle el corte.
- **Cierre:** la frase va sobre la persona en los últimos 2,6 s (`closingOver`). Los cortes de antes conservan su placa.
- **Comienzo:** el texto puede ser una promesa armada con palabras de cualquier parte del video; el orden de lo dicho no se toca. La guía «Comienzo y cierre que retienen» decía lo contrario y se corrigió.
- **Menos efectos sueltos:** uno cada 12 segundos como mucho en lo que manda la IA (`checkEffectsCount`). A mano no hay tope.
- **Chequeo:** cada escena se mira a la mitad y completa, no en secuencias de 6 cuadros. Queda pendiente si se escapan errores de movimiento.
- **La cabeza sobre el panel:** `cleanHead` ajusta el borde del recorte y saca lo angosto que asoma sobre el pelo; una mano o un brazo quedan. Sin sombra alrededor. Un objeto ancho detrás de la cabeza todavía puede salir pegado.
- **Pendiente:** 16:9; medir el recorte en el servidor; el control por código de que un pedido «se note».

### Mostrar cosas reales (2026-12-30)
El operador eligió esto como la primera mejora: un ícono con una palabra explica poco.
- **La IA pide lo que falta** (`asks` en el plan, hasta 3): qué subir, sobre qué palabras y en qué se ve (ventana, celular o foto).
- **Se sube desde el editor, sin rehacer el corte.** Un video a cámara acepta tomas y fotos mientras está en `editing`; no cambia de etapa. Antes había que volver a la subida y la IA cortaba todo otra vez.
- **Lo prepara el mismo trabajo** (`edit.prepare` con `assetId`) y lo suma al catálogo con el texto del pedido: no hace falta que la IA lo mire.
- **Entra solo en el panel** (`showPicture`): las escenas que estaban ahí le hacen lugar. Es un cambio sin guardar, así que se puede deshacer.
- **Grande, para leerlo en un celular:** la ventana ocupa casi todo el ancho y la imagen se recorre de arriba a abajo; el celular asoma por detrás de la cabeza. Las pantallas no llevan el color del video.

### Cortar más (2026-12-30)
Segunda mejora elegida: el último corte real duraba 45 s y dejaba 116 de 150 palabras, con muletillas y frases repetidas.
- **Sin una duración pedida, la IA apunta a entre 25 y 32 s** (`CAMERA_AIM`); hasta 60 solo si cada idea es nueva. También corta adentro de la frase.
- **El código busca el relleno** (`cutPadding`): muletillas, el mismo comienzo dicho dos veces y más de 36 s. Se lo devuelve a la IA una sola vez, y nunca frena un video: si la segunda respuesta sale mal, queda la primera.
- **Solo en el primer corte.** No se usa cuando el operador pide un cambio, cuando grabó con un guion ni, para la duración, cuando pidió una.
- Cuesta una vuelta más de la IA (unos minutos) cuando hay relleno.

### El panel con más vida (2026-12-30)
Tercera mejora elegida.
- **Los íconos se dibujan trazo a trazo y después se mueven según lo que son** (`iconPose`): el sol gira, el corazón late, la campana suena. Se mueve solo el que se está nombrando.
- **Una o dos tarjetas son más grandes**, para llenar el panel.

- **Cada cosa entra en la palabra que la nombra** (`panelOnItsWords`): si la IA la puso antes, el código la mueve. Una escena que queda sin tiempo se junta con la siguiente.

### Elegir el comienzo (2026-12-30)
Cuarta mejora elegida.
- **La IA propone hasta tres textos para el comienzo** (`hook` y `openings`), cada uno por otro lado. Los repetidos y los que dicen un número que no se dijo no se ofrecen.
- **Se eligen en «Textos»**, sin otro pedido a la IA. Cambia el texto grande, no lo primero que dice la persona.

### Estilo fijo por marca (2026-12-30)
Quinta mejora elegida. Amplía el ADR 0052, que hace que cada video salga distinto.
- **Se fija desde un video que gusta**, en «Estilo»: cámara, letras, animación de los textos, sonidos, transición y música (`brands.video_look`). Los videos a cámara nuevos de esa marca arrancan así.
- **Manda sobre todo lo demás**: lo que elija la IA, lo usado hace poco y las tipografías de la marca. En cada video se puede cambiar.
- **Sin estilo fijo, todo sigue como en el ADR 0052.** Se saca con «Que elija la IA».

### Menos espera (2026-12-30)
Sexta mejora elegida.
- **Se descartó recortar un cuadro de cada dos.** Medido con el video de prueba: promediar los vecinos solo sirve en uno de cada diez cuadros intermedios (la persona se mueve mucho); en el resto deja bordes fantasma. Más hilos de procesador tampoco aceleran el modelo (unos 0,65 s por cuadro en la PC de la fábrica).
- **El recorte de cada cuadro se guarda** (`cutout/<asset>/<cuadro>.matte`) y lo comparten los textos gigantes y el panel. Antes el de los textos se rehacía en cada exportación: en el video de prueba, 88 s que ahora son menos de 2. La primera exportación tarda lo mismo.

### Antes y después (2026-12-31)
Pedido del operador a partir de un TikTok de referencia; aprobó una muestra (`spikes/antes-despues`).
- **Es un segundo video**, además del normal: la grabación sin editar al lado del corte, en el mismo instante, y abajo toda la grabación con lo que se sacó. Solo en 9:16.
- **Se elige al exportar**, con dos líneas de título y un llamado a la acción opcional que escribe el operador. Queda en el plan (`beforeAfter`), sin migración: un reintento lo encuentra y un corte nuevo de la IA lo conserva.
- **Los segundos los mide el código**, de la grabación y del video terminado.
- **Se dibuja sobre el video ya exportado** (`render/antes-despues.mp4`), sin volver a recortar a la persona. Si falla, el video principal sale igual y la revisión lo avisa.
- **Tarda:** 31 s de video, 7 minutos en la PC de la fábrica con otras tareas andando. Falta medirlo solo y en el servidor.

## Lo que decidió el operador
1. **Panel claro** (crema), con el acento de la marca.
2. **La IA elige el formato** y se puede cambiar.
3. **Pendiente: con qué grabación se prueba la P4.** Se propone una nueva de 30 a 40 s que explique algo real: «eje radev» es una prueba del editor y tiene poco para mostrar.

## Consecuencias
- Sin costo mensual nuevo: el recorte y los bloques corren con lo que ya está instalado.
- Exportar tarda más la primera vez; cuánto, lo dice la P1.
- Las ediciones hechas no cambian.
