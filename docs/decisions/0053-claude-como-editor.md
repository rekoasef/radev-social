# ADR 0053 — Claude como editor de los videos a cámara

- Fecha: 2026-12-28
- Estado: **aprobada** (2026-12-28). El operador pidió que Claude decida todo en la edición, delegó la elección del camino («hacelo vos») y aprobó las etapas D0 a D5.
- Cambia el ADR 0037 (videos a cámara) y deja sin efecto, para los videos a cámara, las reglas fijas de cámara y efectos de los ADR 0040 y 0049.
- Numeración: nació como 0051 en la PC de casa; pasó a 0053 el 2026-12-29, al unirse con las oficinas de edición (ADR 0051), que ya cubren la etapa D4.

## Contexto

El 2026-12-28 se hizo la primera prueba real en producción: una grabación de 80 s («Prueba editor video») en la que el operador le daba instrucciones al editor. El resultado fue malo. Lo único que salió bien fueron los subtítulos. Mirando el plan y el código:

1. **Tomó las instrucciones como contenido.** El corte está pensado para convertir la grabación en un video publicable, así que sacó como «comentarios de prueba» justo lo que se le pedía (el silencio para probar los cortes, «me gusta esta luz», las transiciones). Por eso el video termina a mitad del mensaje (en «lo dejo a su criterio», 49,7 s).
2. **No ve.** Recibe la transcripción y un cuadro cada 4 segundos. Cuando el operador dice «acá, acá y acá» señalando con el dedo (26 a 28 s), no tiene forma de saber dónde.
3. **No sabía qué es Lumus.** La edición no tenía marca ni guías: no había de dónde sacar frases.
4. **Decide poco.** La IA elige qué frases quedan, el gancho, hasta 6 palabras gigantes y el tipo. Los zooms los pone el código (alternar en cada corte y acercarse en las palabras fuertes) y, sin la cara marcada a mano, apunta al centro (`DEFAULT_FACE`). Los efectos de «Con energía» también los ubica el código. Nada de eso mira lo que se dice.
5. **No puede tocar el color** (ADR 0041: la IA no tiene control de color), aunque se lo pidan.
6. **No revisa lo que hizo.** Nadie mira el resultado antes del operador.

Además, en el servidor (2 núcleos ARM, 11 GB) el plan tardó 3,4 min, el recorte de la persona 5 min, y el render se quedó sin memoria dos veces (Remotion llegó a 4,4 GB con el tope de 6 GB del `video-worker`) y quedó reintentando solo.

Lo que pide el operador: **pasarle el material en crudo y que Claude lo edite**, como si se lo diera a Claude con HyperFrames: que entienda lo que dice, lo que señala, sus guías, y decida cada cosa.

## Decisión (propuesta)

**Claude dirige y el código dibuja, con un espacio libre acotado para gráficos propios** (camino C).

### 1. Claude decide todo; el código no inventa decisiones
El plan pasa a ser una **línea de tiempo de decisiones** que escribe Claude:
- **Cortes**: qué queda y qué sale (como hoy, siempre con palabras que existen, regla 9).
- **Cámara**, tramo por tramo: qué tan cerca, hacia qué punto (la cara, la mano, lo que se señala) y cómo llega (corte, acercamiento lento, golpe).
- **Textos**: qué dice cada uno, dónde va, cuándo entra y sale, con qué estilo y animación (las de los ADR 0047 y 0048), adelante o detrás de la persona.
- **Gráficos** del vocabulario (pasos, comparación, círculo, carteles) y transiciones.
- **Color**, con los mismos controles del ADR 0043 (brillo, contraste, temperatura…). Deja de ser solo manual.
- **Sonido**: música, efectos y en qué momentos (juegos del ADR 0050).

El código **valida** (Zod, regla 4), **controla** (que nada tape la cara, zonas seguras, números solo de datos provistos) y **dibuja**. Si Claude no pide un zoom, no hay zoom: las reglas fijas de cámara y efectos quedan solo como ejemplos en sus instrucciones. Los estilos («Con movimiento», «Sobrio», «Con energía») pasan a ser **criterio que lee Claude**, no reglas del código.

### 2. Que vea el video
- Cuadros cada 1 s, y **cada 0,2 s alrededor de las palabras que señalan** («acá», «esto», «mirá», «ahí») y de los silencios. Van en hojas de contacto con la hora marcada, para gastar menos.
- El código le da **dónde está la cara y las manos** en cada cuadro (detección gratuita en CPU; el modelo se elige en D2). Así la cámara apunta bien sin marcar la cara a mano, y un texto puede ir donde señala el dedo.

### 3. Órdenes dichas en la grabación
Claude separa cada frase en **para el público** u **orden al editor**. Las órdenes se cumplen y, salvo que se diga otra cosa, salen del video. En el panel aparece «Lo que pediste en la grabación», con lo que se hizo y lo que no (como «De tu guía: …» del ADR 0041).

### 4. Que revise su trabajo
Después del plan, el `video-worker` dibuja **cuadros sueltos** de los momentos clave con la composición real (`renderStill` de Remotion, sin render completo). Claude los mira y corrige lo que quedó mal (cara tapada, zoom hacia la nada, texto cortado). Hasta 2 vueltas. Recién ahí se abre en el editor.

### 5. Gráficos propios, en un espacio acotado
Además del vocabulario, Claude puede **diseñar un gráfico** para un momento (una animación que explica algo): dentro de un recuadro, con duración fija, solo HTML/CSS/SVG sin scripts ni red, con la tipografía y los colores de la marca. Si no pasa el control, ese momento queda sin gráfico y el resto del video sigue igual.

### Lo que no cambia
- El operador ve y cambia todo en el editor, y aprueba antes de exportar.
- `claude -p` fuera del repo (regla 7), Zod en todo lo generado (regla 4), números solo de datos provistos (regla 9).
- Las guías (ADR 0041) siguen siendo la forma de corregir el criterio: este ADR le da a Claude con qué cumplirlas.
- **Marca:** una edición sin marca sigue siendo válida, pero si la grabación nombra una marca cargada, el panel avisa que conviene elegirla.

## Alternativas descartadas
- **A. Solo el vocabulario, sin gráficos propios.** Resultados parejos, pero Claude no puede resolver algo que no esté previsto. Queda como base de C.
- **B. Claude escribe el video entero como código (estilo HyperFrames).** Libertad total, pero un video puede salir muy bien y el siguiente roto, no se puede validar con Zod (es código, no datos), tarda más y nos saca de Remotion. HyperFrames rinde en piezas cortas de diseño; para una grabación de una persona, lo crítico es no taparla y cortar bien.

## Consecuencias
- El pedido del corte crece (imágenes y más decisiones): se estima entre 5 y 10 min por plan, más las vueltas de revisión. Sigue sin costo extra: va con la suscripción (regla 13). Hay que medirlo en D0.
- Buena parte del código que hoy decide (`camera/shots.ts`, `camera/accents.ts`, la elección de efectos) pasa a solo dibujar lo que se le pide.
- Las ediciones ya hechas siguen abriendo con su plan viejo (`schema_version`).
- **Velocidad y memoria en el servidor**, aparte de este ADR pero necesario: limitar la memoria del render de Remotion (cuadros en paralelo, caché) para que no muera, y medir en D0 cuánto más rápido es en la PC de casa.

## Etapas
- **D0** Punto de partida: la misma grabación en local, con el editor de hoy, midiendo cada etapa. Arreglo de la memoria del render en el servidor.
- **D1** Órdenes en la grabación, y aviso de marca.
- **D2** Que vea: cuadros densos donde se señala, cara y manos.
- **D3** El director completo: nueva línea de tiempo de decisiones (schema v2) y el dibujo que la sigue; color y cámara en manos de Claude.
- **D4** La revisión con cuadros sueltos.
- **D5** Gráficos propios en espacio acotado.

Cada etapa se prueba con la misma grabación (`IMG_9931.MOV`) y se compara con la anterior antes de seguir.

## Avance

### D0 (2026-12-28, PC de casa)
La misma grabación, el mismo pedido y sin marca («Prueba Radev», base local, `video-worker` en Docker):

| Etapa | PC de casa | Servidor |
|---|---|---|
| Preparar | ~1,7 min | 5,5 min |
| Transcribir | 1,7 min | 4,2 min |
| Plan (Claude, ~16.000 tokens de salida) | 2,9 min | 3,4 min |
| Recortar la persona (5-6 palabras gigantes) | 2,7 min | 5 min |
| Dibujar (1.466 cuadros) | 5,8 min | nunca terminó |

El plan repitió los errores del servidor. Mirado cuadro por cuadro (`Prueba-Radev-local.mp4`, 48,9 s):
1. **Fuera de cuadro 7 s** (0:20-0:26, «frases sobre Lumus acá, acá y acá»): zoom cerrado al centro (`DEFAULT_FACE`) con la persona inclinada a un costado. Lo peor del video.
2. **Zoom en serrucho** cada 1 a 3 s: alternar en cada corte + palabra fuerte + abrirse en cada palabra gigante.
3. **Palabras gigantes tapadas por la cabeza** («INTELI…ARTI», «LUMI…DAD») y copiadas sueltas, sin idea.
4. **La «cara estirada» no es del render** (la luz redonda del techo sigue redonda): es el gran angular del iPhone al acercarse, agrandado por el zoom.
5. **Final abrupto**: «su criterio» dura un tercio de segundo antes de la placa; la placa dice «QUE SEA un poco creativo».
6. **Ninguna orden cumplida.** Bien: los subtítulos y «LUMUS» detrás.
7. **Sin cuadros de la grabación para la IA** cuando no hay tomas de apoyo: `frames()` solo se pide con catálogo. Va en D2.

**Memoria del render:** el compositor de Remotion usa por defecto la mitad de la memoria de la máquina como caché de cuadros. En el servidor (11,6 GB) eso pasaba el tope de 6 GB del `video-worker`. Con `offthreadVideoCacheSizeInBytes` en 1 GB y el mismo tope en local, el render terminó (pico 5,4 GB); queda en 512 MB para tener margen.

### D1 (2026-12-28)
- `orders` en la respuesta y en el plan: qué pidió, si se hizo y cómo. Sus palabras salen del video salvo `keep`; el código lo controla (`checkCameraOrders`) y, si después de la segunda vuelta una orden sigue mal, sale solo esa nota.
- `color`: Claude elige brillo, contraste, temperatura y saturación (±60) solo si una orden o una guía lo pide. Gana sobre el de la marca y el del operador; si lo devuelve igual, se queda el del operador (que puede ir hasta ±100). Claude ahora ve el color actual en `plan-actual.json`. **Cambia el ADR 0041:** el color ya no queda fuera de la IA.
- En el panel: «Lo que pediste en la grabación», con lo hecho y lo que no.
- Aviso de marca: si la grabación nombra una marca cargada y la edición no tiene, el panel lo dice (`brandsNamedIn`).

**Prueba con la IA real (misma grabación):**
- Primera vuelta: detectó las 6 órdenes, pero sacó todas sus palabras y el video quedó de 12 s. «Lumus atrás mío» no se pudo cumplir porque sacó justo el momento que señalaba.
- Se sumó la regla de que una orden que señala un momento, o un video que ES la prueba, conserva sus palabras. Segunda vuelta: 4 de 6 hechas, entre ellas «LUMUS» gigante detrás en el momento señalado y el brillo +15. Las dos que no se hicieron dan la razón correcta: no dijo qué tenían que decir las frases, y no hay transiciones con una sola toma.

**Hallazgo: la transcripción no encuentra ningún silencio en esta grabación.** El umbral es el volumen medio − 14 dB (−42 dB), y el ruido de la pieza está entre −39 y −43 dB. Todo queda como una sola frase, y cada palabra empieza donde terminó la anterior: «Para» dura 6 s (52,3 a 58,2), y dentro de esos 6 s está el silencio de prueba. Por eso los cortes no respetan las pausas. Propuesta, sin hacer: medir el piso de ruido (percentil bajo del volumen por ventanas) y poner el umbral unos dB por encima de ese piso, no por debajo del volumen medio. Además, limitar cuánto puede durar una palabra según sus letras, para que una pausa no quede pegada a una palabra.

### Silencios y primera parte de D2 (2026-12-29, PC de la fábrica)
- **Silencios.** `silencedetect` compara picos sueltos, y los del ruido pasaban cualquier límite puesto debajo de la voz. Ahora el volumen se mide por ventanas de 30 ms y el límite sube desde el ruido de la propia grabación (percentil 5) hacia la voz (percentil 90). En esta grabación da −39,7 dB y 30 tramos con palabras o ruidos. Una palabra dura como mucho 0,5 s + 0,13 s por letra; lo que sobra es pausa.
- **Cara: YuNet** (OpenCV, MIT, 230 KB), con la librería que ya usa el recorte. Encontró la cara en 318 de 320 cuadros en 13 s. Se descartó sacarla del recorte de la persona (MODNet): tarda unas 40 veces más y confunde un brazo levantado con la cabeza.
- **Cámara:** sigue la cara suavizada (0,45 s), deja 3,5 s entre movimientos que se notan y la cara no pasa del 38% del alto. Si el operador marca la cara a mano, manda su punto.
- **Límite conocido:** con la cara pegada al borde de la grabación no se puede centrar sin mostrar el borde. Una palabra larga («LUMINOSIDAD») con la cabeza alta queda con algunas letras tapadas en parte.
- **Falta de D2:** las manos, y cuadros más seguidos donde señala. La etapa D4 la cubren las oficinas (ADR 0051).

### D3, primer paso: la cámara (2026-12-29, PC de la fábrica)
Pedido del operador: «quiero que la IA sepa cuándo va un zoom y cuándo no». D3 se hace en pasos: **cámara** (este), efectos y transiciones por corte, textos (dónde y cuánto), y después la línea de tiempo del panel para corregirlo a mano.

- **`camera` en el plan** (`camera/moves.ts`): una lista de decisiones. Cada una dice en qué palabra empieza, qué tan cerca (`zoom`, 1 = como se grabó), cómo llega (`cut`, `snap`, `glide`, `slow` hasta otra palabra), qué mira (la cara, o un punto que se ve en los cuadros), con qué pulso (`still`, `handheld`, `pan`, `tilt`) y por qué. Dura hasta la siguiente.
- **Sin decisiones, la cámara queda quieta.** En un corte nuevo no corre ninguna regla que mueva la cámara: ni alternar en los cortes, ni entrar en la palabra fuerte, ni la deriva, ni el rebote al volver de una toma, ni el golpe del estilo con energía. El look dejó de elegir un movimiento para todo el video.
- **Lo que el código limita:** la cara no pasa del 38% del alto (`encuadre.txt` le dice a la IA hasta dónde puede en cada tramo), no se ve el borde de la grabación, al mirar un punto la cara queda en cuadro, y con un texto gigante la cámara va abierta (`checkCameraMoves` se lo devuelve a la IA; si insiste, sale solo esa decisión).
- **Los cortes de antes no tienen `camera`** y siguen con sus reglas (`cameraShots`), también si se les pide otro cambio. Pidiendo «decidí vos la cámara» pasan a la forma nueva.
- **Panel:** «Movimiento de cámara» lista las decisiones con su motivo; se cambian, se sacan o se agregan desde una palabra.
- **Siguen por regla hasta el próximo paso:** el temblor de las palabras gigantes, los barridos, las luces y en qué cortes va la transición.

**Prueba con la IA real** (misma grabación, como primer corte): 10 decisiones con su motivo, entre zoom 1 y 1,45. Se acerca de a poco hasta «inteligencia artificial», abre donde va «LUMUS» y se acerca apenas en «me voy a quedar callado». En los cuadros la cara está siempre en cuadro. Tardó 5,5 min: 5 el corte y 0,5 una corrección, por tres pedazos que cruzaban una pausa. No usó `point` en esta grabación: sin probar con la IA real.

### D3, segundo paso: transiciones y efectos (2026-12-29, PC de la fábrica)
- **`effects` en el plan** (`camera/effects.ts`): una lista, cada uno con su palabra, su tipo y su motivo. Las ocho transiciones de la biblioteca van en la primera palabra después de un corte, donde entra una toma o donde se vuelve a la persona. Los golpes (`punch`, `shake`, `leak`) van sobre la palabra que los pide, en cualquier estilo.
- **Lo que no se pide es un corte seco**, también en las tomas de apoyo (antes entraban siempre de costado, con zoom o con destello). Ya no se reparten por regla la transición, los barridos, el temblor de las palabras gigantes ni la luz al volver de una toma.
- **Lo que el código limita** (`placeEffects`, el mismo para el control y para el dibujo): que haya un cambio de imagen en esa palabra, que no se mueva la imagen con un texto gigante o el logo a la vista, ni media pantalla partida, y que dos efectos no se pisen. Se le devuelve a la IA una vez; si insiste, sale solo ese efecto.
- **El look sigue eligiendo una transición principal**, para que los videos de una marca no se repitan (ADR 0052): es la que la IA usa casi siempre en `effects`.
- **Los cortes de antes no tienen `effects`** y siguen con sus reglas hasta que se pida «decidí vos las transiciones y los efectos».
- **Panel:** «Transiciones y efectos» los lista con su motivo; se cambian, se sacan o se agregan desde una palabra. Si un cambio a mano saca el corte donde iba uno, dice por qué no se ve.
- **Siguen por regla:** los sonidos que no son de un efecto (el toque de la palabra fuerte, el de las palabras gigantes y los carteles).

**Prueba con la IA real** (misma grabación): en 21 cortes puso 3 transiciones de zoom, un golpe en «me gusta esta luz» y una luz cálida al final. Vistos cuadro por cuadro, caen donde corresponde. Tardó 8 min (6,4 el corte y 1,8 la corrección); el tope por pedido pasó de 8 a 12 min.

### D3, tercer paso: los textos (2026-12-29, PC de la fábrica)

- **Textos libres** (`labels`, `camera/labels.ts`): qué dice, en qué palabra aparece, hasta cuál se queda, en qué lugar del cuadro y de qué tamaño. Los decide la IA, sobre todo para lo que la persona pide o señala. Se cambian a mano en «Textos libres».
- **Cuánto duran** los de siempre: el comienzo (`hookUntil`), los carteles y las palabras gigantes (`until`) pueden quedarse hasta una palabra. Sin eso, el tiempo de siempre.
- **El código solo cuida:** que el texto entre en el cuadro y no toque la cabeza, los subtítulos ni otro texto (lo corre lo mínimo o lo parte en renglones), que no haya más de tres a la vez y que diga **solo palabras que se dijeron o que escribió el cliente**. Si piden frases y nadie las dio, la orden queda sin hacer y pide el texto.
- **Adónde señala** (`camera/pointing.ts`, lo que faltaba de D2): un pedido corto y aparte (unos 6 s) mira dos cuadros grandes de cada «acá», «ahí», «esto». La IA dice dónde está el dedo **en píxeles** y el código calcula el lugar. Se midió: junto con todo el corte ponía el texto sobre la cara; con cuadros de 384 px o pidiendo partes del cuadro en vez de píxeles, erraba por un cuarto del cuadro.
- **Los subtítulos no repiten** lo que un texto grande está diciendo en ese momento (solo en cortes nuevos).
- **El chequeo no reescribe textos** después de un cambio pedido: si devuelve el corte, los textos vuelven a ser los que estaban, y la oficina de imagen sabe qué cambio se pidió.
- **Los cortes de antes** se abren igual.
- **Probado con la grabación real**, con tres frases de ejemplo escritas en el pedido: cada una cae en su «acá» y a la altura del dedo. Falta: verlo en movimiento y probar el paso con el chequeo de verdad.

### Paso 4: la línea de tiempo (2026-12-29, PC de la fábrica)

- **Abajo, a todo el ancho y siempre a la vista** (`camera-timeline.tsx`), con pistas: textos, cámara, tomas, cortes, efectos, voz y música. Se puede ocultar. Muestra lo que decidió la IA; el código no agrega nada.
- **Todo cae en una palabra.** Lo que se arrastra se pega a la palabra más cercana que quedó en el video (`camera/timeline.ts`), porque el corte entero está atado a palabras: si después sale una frase, lo demás no se corre. Una transición solo cae donde cambia la imagen.
- **Qué se hace ahí:** mover y estirar textos y acercamientos, mover efectos, recortar o alargar un corte por los bordes (entran y salen palabras enteras), sacar con Supr, y sumar un texto, un acercamiento o un efecto donde está el cursor. Con el teclado, las flechas mueven a la palabra vecina. Las tomas se eligen y se sacan; se ponen desde el texto, como antes.
- **El marco es el de las ediciones con tomas** (`timeline-frame.tsx`): regla, cursor y acercamiento, uno solo para las dos.
- **En los cortes de antes** la cámara y los efectos se ven pero no se arrastran: los pone una regla.
- **La onda de la voz** se dibuja en grabaciones de hasta 5 minutos: el navegador tiene que leer el archivo entero.
- **De paso:** al guardar, el editor volvía por un momento a la versión anterior y perdía lo que se hacía enseguida y el «Deshacer». Pasaba en las dos clases de edición.

### D5: gráficos propios diseñados por la IA (2026-12-29, PC de la fábrica)

- **Cambio sobre lo escrito en §5: el gráfico no es HTML, son datos.** La IA devuelve una lista de formas (caja, círculo, trazo, ícono, texto) con cuándo entra cada una, y el código las dibuja en SVG (`camera/graphics.ts`, `render/CameraGraphic.tsx`). Motivos: una animación de CSS corre con el reloj del navegador y no con el cuadro que Remotion está dibujando, así que el video saldría distinto del editor; los datos se validan con Zod (regla 4) y se pueden medir y corregir a mano; y no hay código ajeno que controlar.
- **Dos decisiones, dos pedidos.** La que corta dice si hace falta un gráfico, en qué palabras, dónde y qué tiene que mostrar (`graphics` en el plan, hasta tres; casi siempre ninguno o uno). Otra (`edits/camera-graphics.ts`) lo diseña con las palabras y sus segundos, así cada cosa entra cuando se la nombra.
- **Primero el lugar, después el dibujo** (`fitGraphics`): el código mide el aire libre sobre la cabeza y ajusta la forma del recuadro antes de diseñar. Achicarlo después lo dejaba ilegible.
- **Lo que el código controla** (`checkGraphic`): textos dentro del lienzo, legibles, con contraste, sin pisarse, tacharse ni quedar a medias sobre una caja; que las formas llenen el recuadro y no haya un recuadro vacío; que todo llegue a verse; y **solo palabras que se dijeron o que escribió el cliente, sin números inventados**. Mientras hay un gráfico no va ningún otro texto grande ni una toma (`checkCameraGraphics`).
- **La IA lo ve dibujado** en tres momentos y lo corrige. Si no pasa el control, ese momento queda sin gráfico, el aviso lo dice, y el video sigue.
- **Un dibujo que ya está se conserva** mientras no se pida cambiarlo (`keepDesigns`).
- **Panel:** la lista «Gráficos» cambia sus textos, tamaño y lugar, y lo saca; en la línea de tiempo se mueve y se estira como los demás.
- **Los cortes de antes** no tienen `graphics` y se abren igual.
- **Tope de 15 minutos** para todos los gráficos de un corte: el trabajo tiene una hora en la cola y el corte ya usa buena parte. Lo que no llega, no va.

**Prueba con la IA real** (misma grabación; encargos sueltos y dos cortes enteros que pedían un gráfico): sin pedirlo, no puso ninguno. Con un encargo de una sola idea («tres palabras sueltas se juntan y se vuelven video») sale grande, claro y con cada cosa en su palabra. Con uno recargado sale regular aunque se corrija; por eso a la que corta se le pide una idea por gráfico, aunque todavía a veces mete de más. En un corte entero el gráfico quedó afuera por letra chica: ahora recibe el ancho medido de cada palabra y tiene tope de tres textos, y ese mismo encargo pasó en las dos pruebas que terminaron. Cada gráfico suma entre 4 y 10 minutos. Sin probar: verlo en movimiento, con sonido, y con el chequeo de verdad.

### Primer corte entero con todo lo del ADR (2026-12-29, PC de la fábrica)

La edición «eje radev», rehecha desde cero por la IA y con el chequeo de verdad: 31 minutos, dos vueltas. Cumplió los pedidos de la grabación y avisó que faltan las tres frases. No puso ningún gráfico.

**El chequeo confundía una transición a medio pasar con un error**, porque ve cuadros sueltos: hizo sacar transiciones buenas y acortar el texto del comienzo. Ahora `reviewFrames` toma los cuadros de un corte fuera de su transición, y las instrucciones dicen que un efecto a medias no es una falla. Sin probar todavía con la IA real.

### Paso 5: el editor a pantalla completa (2026-12-30)
Pedido del operador: toda la interfaz de CapCut y no solo la línea de tiempo, y que sea fácil de usar. La página tenía todos los controles apilados y a la vista.
- **Cuatro zonas,** como el editor de tomas (ADR 0037): pestañas (Guion, Material, Textos, Efectos, Audio, Subtítulos, Estilo, IA), reproductor, lo elegido y línea de tiempo.
- **A la izquierda se agrega, a la derecha se ajusta.** Lo que se suma cae en la palabra elegida o en la del cursor, y queda elegido. Una transición busca el corte más cercano donde se ve.
- **Una toma se arrastra** de «Material» a la línea de tiempo. **Un texto o un gráfico se arrastra** sobre el video.
- **Menos información:** una palabra ofrece lo común y el resto en «Más»; lo que quedó afuera del corte, las razones de la IA y las versiones van plegadas; las marcas sobre el texto son un punto.
- **Teclas:** espacio reproduce, flechas avanzan un cuadro (con Shift, un segundo), Supr saca, Escape suelta.
- En el celular sigue la vista para mirar y pedirle cambios a la IA.
