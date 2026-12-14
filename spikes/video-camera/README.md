# C0: videos a cámara (ADR 0037, 2026-12-14)

Prueba fuera del sistema: de una grabación hablando a cámara, con errores y pausas, a un video cortado por frases, con tomas de apoyo, subtítulos, música y efectos. No usa la base ni ElevenLabs.

```
docker build --target whisper -t radev-whisper:c0 .            # desde la raíz: Whisper compilado
# modelo: ggml-large-v3-turbo-q5_0.bin (547 MB, huggingface.co/ggerganov/whisper.cpp)
node listen.mjs <grabación> <carpeta> --model <modelo.bin>      # qué se dijo y cuándo
pnpm plan <grabación> <carpeta> <tomas de apoyo> [--note "…"]   # la IA: catálogo de tomas y plan
pnpm build <grabación> <carpeta> <tomas de apoyo> <salida.mp4>  # cortes, sonido y render
#   --sound: solo la mezcla (mix.wav) · --stills 1,9.5: cuadros sueltos
#   CHROME=<ruta> usa un Chrome ya bajado · ACCENT=#rrggbb, el color de la marca
```

Cada paso deja su resultado en la carpeta (`phrases.json`, `catalog.json`, `plan.json`); borrar uno lo rehace.

## Cómo queda (grabación real de Parce: 143 s de WhatsApp y 5 tomas de apoyo)

- **37 s de video.** Whisper volvió a escuchar la mezcla terminada, con música, y oyó las 114 palabras.
- **Primera versión:** cortes secos, una toma por frase, sin música. Al operador le gustó el corte y pidió mejorar sonido, música, transiciones, subtítulos y que la imagen tenga lógica con lo que se dice.
- **Segunda versión:** dos pedidos a la IA. El primero anota qué muestra cada segundo de las tomas (93 cuadros, 82 s); el segundo arma el video con ese catálogo. Con una nota de corrección, ~USD 0,60 de lista en total (suscripción).

- **Tercera versión:** gráficos animados (`src/Graphics.tsx`). La IA los elige en un pedido aparte (`graphics.json`): pasos, comparación, círculo y frase de cierre. La primera vez eligió solo el círculo; con ejemplos en la regla, los cuatro. Lo puesto a mano va en `manual.json` (recortes de la comparación y recorrido de lo que se marca, cuadro por cuadro) y `logo.json` (el logo como trazos).

## Qué cambia para C1 a C4

| Hallazgo | Qué hacer |
|---|---|
| Los tiempos comunes de Whisper (los que usa hoy `video-worker`) erran 0,6 s y hasta 1,6 s | Alineación DTW (`-dtw`): el **final** de cada palabra queda a 0,06 s; el 90 %, a 0,2 s o menos |
| El modelo `small` entiende mal a una persona real | `large-v3-turbo` q5: 547 MB. Tardó 1,5 veces lo que dura la grabación en esta PC; **falta medirlo en el servidor** |
| Se saltea arranques fallidos y ruidos | Un tramo con sonido y sin palabras no entra. No volver a escucharlo: inventa («Gracias por ver el video») |
| Inventa palabras donde nadie habla, todas en el mismo instante | Se descartan por código |
| Escuchar el video ya cortado da mejor texto («se tiza a mano» y no «se pisa») | Segunda escucha del corte para los subtítulos |
| Una toma por frase pone imágenes sin relación | La toma va sobre **las palabras** que ilustra, elegida de un catálogo hecho antes: lo mismo que se dice o un paso del mismo proceso; si no hay, la persona |
| Volver menos de un segundo a la persona entre dos tomas parece un error | Se estira la toma anterior |
| Una toma horizontal con gente a los dos lados se pierde en vertical | Pantalla partida (`focus: sides`) |
| La IA ubica mal la cara, también con una grilla encima (0,25 y era 0,47) | Detectarla por código o marcarla en el editor |
| Deja charla previa como gancho («Estamos on, amigo») | Regla en el prompt y nota del operador (la corrigió en 29 s sin tocar el resto) |

**A mano en esta prueba:** la cara, el texto del gancho, la puntuación de tres palabras y cinco palabras de la transcripción («tiza», «elegís», «comprás», «tirás», «ponés»).

**Sonido:** voz con ecualizador, compresor y −14 LUFS; música hecha por código (hip hop lento, 88 BPM) que entra en una idea nueva, calla en la pregunta y baja sola cuando hablan; efectos también por código; y el sonido real de las tomas, bajito.

**Sin probar:** otra persona, ruido de calle, grabaciones de más de 3 minutos. El render tardó unos 4 minutos en esta PC; en el servidor va a ser más.
