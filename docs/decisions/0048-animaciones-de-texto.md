# ADR 0048 — Animaciones de los textos en los videos a cámara

- Fecha: 2026-12-23
- Estado: **aceptada** (el operador pidió seguir con ellas el 2026-12-23, sobre el plan de la edición profesional).

## Contexto
Los textos de un video a cámara entraban siempre igual: palabra por palabra, con un salto. El operador quiere una edición más profesional, con variedad.

## Decisión
- **Cinco formas, una por video:** Salto (la de siempre), Letra por letra, Máquina de escribir, Subrayado y Resaltador. Se elige en el corte, «Animación de los textos». Sin elegir, Salto: las ediciones hechas y los videos nuevos no cambian. Rehacer el corte la conserva.
- **Dos familias:** las que mueven letras van en todos los textos grandes (comienzo, palabras gigantes, carteles y placa final). Las que marcan el título (Subrayado y Resaltador) van solo en el comienzo, si va adelante, y en la placa final: detrás de la persona la cabeza taparía la marca, y el cartel ya es una franja.
- **El tiempo lo cuida el código:** un texto termina de entrar antes de la mitad de lo que está en pantalla, por largo que sea (`letterPace`).
- El color de la marca pinta el trazo y la franja; el texto resaltado cambia a claro u oscuro para leerse.

## Alternativas descartadas
- **Una animación por texto, o keyframes:** más controles, y un video con todas mezcladas se ve desprolijo.
