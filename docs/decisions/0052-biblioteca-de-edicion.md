# ADR 0052 — Biblioteca de edición: la IA elige el look de cada video a cámara

- Fecha: 2026-12-24
- Estado: **aceptada** (2026-12-24, por el operador). B1 a B5 programadas el mismo día.
- Cambia los ADR 0047 y 0048 (el look lo elegía solo el operador) y amplía el 0049 y el 0050.

## Contexto
El operador quiere una biblioteca como la de CapCut (letras, sonidos, transiciones, animaciones, movimientos de cámara y música) y que la IA elija en cada video, para que no salgan todos iguales. Ya hay 6 combinaciones de letras, 5 animaciones de texto, 3 estilos y 3 juegos de sonido, pero todo video nuevo arranca con los mismos.

El ADR 0040 descartó que la IA eligiera el estilo de los documentales porque tiende a elegir siempre lo mismo. Acá se evita con la regla 2.

## Decisión
1. **El look** de un video son sus elecciones de la biblioteca: letras, animación de los textos, estilo y juego de sonido. Más adelante, también transición y música.
2. **El código acota y la IA elige.** De cada grupo, el código saca lo que usaron los 2 últimos videos a cámara de la marca, sin contar los descartados (en los grupos de tres opciones, solo lo del último: si no, quedaría una sola); la IA elige entre lo que queda, según el tema y el tono, y dice por qué en una frase. Va en el mismo pedido del corte, sin una llamada más.
3. **Combinaciones que no van:** una lista corta en código (por ejemplo, «Sobrio» con el juego Digital). Se valida; si la IA contesta algo que no está o no combina, el código pone lo primero permitido y el corte no se frena.
4. **Manda el operador.** Si el pedido o una guía piden un look, se puede repetir uno usado hace poco. Todo se sigue cambiando en el corte. Rehacer el corte, o que lo devuelva el chequeo (ADR 0051), no cambia el look. Si la marca fijó sus letras en Identidad, se usan esas y la IA no las elige; ahí mismo se puede volver a «La IA elige en cada video», que es como arranca una marca.
5. **Las ediciones hechas no cambian.**

## Etapas
De a una, y cada pieza nueva entra con una muestra que apruebe el operador.
- **B1. Variedad con lo que ya hay:** las reglas de arriba, y en el corte «Por qué este look».
- **B2. Transiciones** entre partes de la charla y al entrar una toma, hechas por código. El operador eligió ocho sobre una muestra (2026-12-24): Barrido, Caída, Zoom, Giro, Desenfoque, Destello, Franja de color e Interferencia; Parpadeo quedó afuera porque corta el ritmo.
  - **Una por video**, parte del look. Va en algunos cortes, no en todos: al menos 4 segundos entre dos (3 en «Con energía», 6 en «Sobrio», 8 si es el Destello). Primero el cambio de grabación, después las tomas que entran, los cortes de la charla y las vueltas.
  - Nunca mientras hay un texto detrás de la persona o el logo al lado de la cara, ni en pantalla partida, ni en la placa final.
  - «Sobrio» solo con Barrido, Desenfoque o Franja; Interferencia solo con el juego Digital.
  - Toma el lugar del barrido propio de «Con energía» (ADR 0049). Cada una suena con el juego de efectos del video.
  - «Sin transición» es lo de siempre: así quedan las ediciones hechas, y el operador la puede elegir.
- **B3. Movimientos de cámara** mientras la persona habla, hechos por código. El operador eligió seis sobre una muestra (2026-12-24): Acercamiento, Alejamiento, Escalones, Paneo, Cámara en mano e Inclinada; Subida y Profundidad quedaron afuera.
  - **Uno por video**, parte del look, en cada parte de la charla. Se suma a los planos y a las palabras fuertes, sin pasar el acercamiento máximo del estilo por más de un toque.
  - Se frena de a poco mientras hay un cartel, un texto detrás de la persona o el logo al lado de la cara, porque se ubican según dónde está la cabeza. Tampoco va en pantalla partida.
  - Escalones e Inclinada solo con «Con energía».
  - «Sin movimiento» es lo de siempre: así quedan las ediciones hechas, y el operador lo puede elegir.
- **B4. Más letras y animaciones.** El operador eligió sobre dos muestras (2026-12-24).
  - **Letras:** Retro, Historieta, Amigable, Cartel y Vanguardia, que se suman a las seis de antes (ADR 0047). Tecno quedó afuera.
  - **Animaciones:** Enfoque, Golpe, Persiana y Descifrado, que se suman a las cinco de antes (ADR 0048). Vuelta y Neón quedaron afuera.
  - Golpe solo con «Con energía»; Descifrado solo con el juego Digital y nunca en «Sobrio»; Historieta nunca en «Sobrio».
  - Golpe suena cuando cae cada palabra larga y Descifrado mientras cambian las letras. Enfoque y Persiana, sin sonido.
  - El registro de licencias es `packages/video/external-assets.json`, y su test es `src/external-assets.test.ts`.
- **B5. Música:** siete temas fabricados por código, sin archivos de nadie: el Hip hop de siempre y Electrónica, Alegre, Épica, Tranquila, Suspenso y Urbana. El operador los escuchó y dejó todos (2026-12-24).
  - **Uno por video**, parte del look. En todos, el ritmo entra en la palabra elegida, el silencio se respeta y el acorde de la placa final va en el tono del tema.
  - Electrónica y Urbana nunca en «Sobrio»; Tranquila nunca en «Con energía».
  - Suenan al mismo volumen entre sí: el nivel de cada uno está medido.
  - Las ediciones hechas siguen con el Hip hop. Si el operador sube una música, va esa.

## Licencias
- Primero, lo hecho por código: no tiene derechos de nadie.
- Lo externo entra solo con licencia que permita uso comercial y monetizar en YouTube, sin costo. Origen, autor, licencia y fecha quedan en un archivo del repo, y un test falla si una pieza externa no los tiene.
- Lo que obligue a nombrar al autor se evita; si entra, el crédito va solo a la descripción.
- No se copian piezas de CapCut: no son nuestras y no tenemos verificado que su licencia permita usarlas afuera de su programa.

## Alternativas descartadas
- **Rotar solo por código**, como en los documentales: varía, pero no mira el tema.
- **Que la IA elija entre todo:** se repite.
- **Elegir la pieza de cada momento:** un video con todo mezclado se ve desprolijo (ADR 0048).
