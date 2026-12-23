# ADR 0046 — Tramos fijos de la marca

- Fecha: 2026-12-23
- Estado: **aceptada** (el operador aprobó el plan el 2026-12-23); T1 programado.

## Contexto
En los videos a cámara (ADR 0037) la frase de la placa final la saca la IA de lo que se dice y cambia en cada video. El operador quiere partes que se repitan en todos los videos de una marca, cargadas una sola vez.

## Decisión
- **T1, el cierre fijo:** una frase por marca (`brands.video_closing`, hasta 80 letras), que se carga en Identidad. Los cortes nuevos a cámara terminan con ella, junto al logo.
  - La pone el código, no la IA: la IA sigue proponiendo la suya, que se guarda aparte para poder volver a ella en ese video.
  - Al rehacer un corte se mantiene la frase que tenía el video. Si el operador la había cambiado, queda la que propone la IA, como hasta ahora.
  - Es texto del operador: no pasa por el control de números, que es para lo que escribe la IA (regla 9).
  - Vacía, todo sigue como antes. Las ediciones que ya existen no cambian, aunque se rehagan.
- **T2, clips fijos:** una intro y un cierre en video, de hasta 5 segundos, con su propio sonido y sin subtítulos encima; se sacan en cada video. La intro, apagada por defecto: en un Short los primeros segundos son del gancho.
- **T3:** lo mismo en las ediciones por tomas.

Se hace de a uno: T2 espera a que el operador vea T1 y tenga los clips.

## Consecuencias
- Migración `0052`, que solo agrega una columna y su control.
