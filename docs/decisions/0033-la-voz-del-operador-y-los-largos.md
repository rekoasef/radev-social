# ADR 0033 — La voz del operador y los videos largos

- Fecha: 2026-11-30
- Estado: aceptada (pedido del operador). Parte 1 (la voz) programada; parte 2 (los largos) detallada en el ADR 0034.
- Amplía los ADR 0027 (voz) y 0029 (oficinas).

## Contexto

El operador quiere sumar un video largo por semana. Con la voz de ElevenLabs (30.000 créditos por mes) un largo de 5 a 8 minutos se come buena parte del mes. Puede grabarlos con su voz.

## Decisión

### Parte 1: la voz del operador (cualquier video)

1. Se elige **en el escritorio del guion**, no al crear el video: si hay una grabación subida, se usa; si no, la voz de la IA. Sirve para videos ya creados y no toca la base.
2. El operador sube **un audio** leyendo el guion (hasta 40 MB). La web lo guarda en `media/videos/<id>/own/` y encola `video.recording`.
3. El `video-worker` lo escucha con **Whisper** (`whisper.cpp` 1.7.6, modelo `small`, en la imagen de Docker, por CPU) y guarda qué palabra oyó en cada momento. El audio no sale de la máquina y no cuesta nada. *(Desde el 2026-12-14, modelo `large-v3-turbo` q5 y tiempos alineados: ADR 0037, C1.)*
4. `alignRecording` empareja eso con las palabras del guion. Con menos del 60 % reconocido, o una escena sin ninguna palabra, no se puede aprobar.
5. Locución corta la grabación por escena igual que la de ElevenLabs (volumen a −14 LUFS, sin el silencio del principio y del final). La descripción no menciona una voz de IA.

### Parte 2: los largos (detalle en el ADR 0034)

Elegir corto o largo al crear el video; el largo es solo horizontal, con 3 o 4 capítulos y **un audio por capítulo**.

## Consecuencias

- La imagen del `video-worker` crece unos 500 MB (el modelo).
- Whisper necesita Docker: con `pnpm` el worker avisa que no está.
- Medido en la PC de la fábrica (Ryzen 5 4600H): 95 s de audio en 79 s, 97,5 % reconocido (con la voz de ElevenLabs; falta con la del operador).
- Cambiar mucho el texto al leer desacomoda las imágenes: se lee lo que está escrito.
