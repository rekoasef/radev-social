# ADR 0047 — Tipografías combinadas en los videos a cámara

- Fecha: 2026-12-23
- Estado: **aceptada** (el operador eligió las seis sobre una muestra el 2026-12-23).

## Contexto
Cada video a cámara (ADR 0037) usaba una sola tipografía, la de títulos de la marca, para todos los textos. El operador quiere que la edición se vea profesional: muchas tipografías y dos en un mismo texto, un título grande y otra letra abajo.

## Decisión
- **Seis combinaciones cerradas**, en código (`packages/video/src/camera/type.ts`): Impacto, Editorial, A mano, Afiche, Calle y Elegante. Son presets, como los de las slides (regla 6): nada de una marca queda escrito en código. «La de la marca» sigue estando: una sola letra para todo, como antes.
- **Se elige una por video**, en el corte. Cada marca puede tener la suya para los videos nuevos (`brands.video_type`, en Identidad); si no eligió, arrancan con Impacto. Las ediciones que ya existen no cambian, aunque se rehagan.
- **Dónde:** el texto del comienzo, las palabras gigantes, los carteles y la placa final. Los subtítulos, los pasos y la comparación siguen en la letra simple, para leerlos rápido.
- **El código parte la frase, no la IA:** corta donde empieza una parte («Lo primero / que vas a tirar»), sin dejar un «que» o un «de» colgando. Con una o dos palabras es todo título; los carteles se parten desde cuatro.
- **Adelante, el título va arriba; detrás de la persona, abajo,** contra la cabeza: al revés, el pelo taparía la segunda línea. Si el título queda corto (menos de 7 letras) no se parte: la cabeza lo taparía. Por lo mismo, su último renglón nunca queda corto.
- **El tamaño lo calcula el código** con el ancho de cada letra, medido en Chrome, y es el mismo en el panel y en el render. El texto del comienzo se achica hasta entrar sobre la cabeza, con un mínimo para que se lea.

## Consecuencias
- Once paquetes de Fontsource (licencias OFL y Apache 2.0) dentro del proyecto: sin costo y sin bajar nada de internet. El navegador carga solo las que usa.
- Migración `0053`, que solo agrega una columna.
- Sumar una combinación es agregarla a la lista, con sus anchos medidos.

## Alternativas descartadas
- **Elegir la letra de cada texto por separado:** más controles y fácil de que quede mal combinado.
- **Que elija la IA:** el estilo es del operador, como el color y el movimiento.

## Nota (2026-12-23): una grabación vertical en un video horizontal
Va entera en el centro, sin recortar a la persona ni seguirle la cara, así que el texto del comienzo y las palabras gigantes le caían encima. Ahora van en la franja libre de la izquierda, en más renglones y lo más grandes que entren (`hookSide`, `sideBlock` y `besideBlock` en `camera/type.ts`). En los demás casos no cambia nada.
