# ADR 0050 — Más efectos de sonido, en tres juegos

- Fecha: 2026-12-23
- Estado: **aceptada** (el operador aprobó el plan el 2026-12-23).

## Contexto
Los efectos de un video a cámara (ADR 0037, C4c) se fabrican por código. Las animaciones de los textos (ADR 0048) y los efectos del estilo «Con energía» (ADR 0049) entraban mudos o con un sonido prestado, y todos los videos sonaban igual.

## Decisión
- **Un sonido para cada cosa nueva**, en el cuadro exacto en que se ve:
  - teclas con «Máquina de escribir», al ritmo de las letras; si van muy rápido, algunas no suenan, para que no zumbe;
  - un trazo con el subrayado y el resaltador;
  - un golpe grave con el temblor y uno seco con el golpe de zoom, en lugar del «pop» de esa palabra;
  - un brillo con la luz cálida.
- **Tres juegos por video**: Clásico, Cine y Digital. Cambian el golpe, el «pop», el tilde, el barrido y las teclas (Cine usa las del Clásico); los demás son los mismos.
- **Por defecto, el Clásico**, idéntico al de antes: lo ya editado suena igual.
- Los tiempos de los textos viven en `camera/motion.ts`, y los usan tanto el dibujo como el sonido.

## Alternativas descartadas
- **Bibliotecas de sonidos:** licencias que controlar, y muchas son de pago.
- **Elegir el sonido de cada momento a mano:** mucho trabajo por video.
