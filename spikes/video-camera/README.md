# C0: videos a cámara (ADR 0037, 2026-12-14)

Prueba fuera del sistema: de una grabación hablando a cámara, con errores y pausas, a un video cortado por frases con tomas de apoyo y subtítulos. No usa la base ni ElevenLabs.

```
docker build --target whisper -t radev-whisper:c0 .            # desde la raíz: Whisper compilado
# modelo: ggml-large-v3-turbo-q5_0.bin (547 MB, huggingface.co/ggerganov/whisper.cpp)
node listen.mjs <grabación> <carpeta> --model <modelo.bin>      # qué se dijo y cuándo
pnpm cut <grabación> <carpeta> <tomas de apoyo> <salida.mp4>    # la IA elige, el código corta
```

`listen.mjs` escucha una vez por carpeta; `cut.mts` reutiliza `plan.json` si ya está (borrarlo para pedir otro corte).

## Resultado con la grabación real (Parce, 143 s de WhatsApp, 5 tomas de apoyo)

36,4 s de video. La IA eligió las 114 palabras del guion, sin repeticiones ni frases a medias, y 3 tomas de apoyo. Un pedido, 82 cuadros, 48 s, USD 0,11 de lista (suscripción). Whisper volvió a escuchar el video terminado y oyó las 114: ningún corte se comió una palabra.

## Qué cambia para C1 a C4

| Hallazgo | Qué hacer |
|---|---|
| Los tiempos comunes de Whisper (los que usa hoy `video-worker`) erran 0,6 s y hasta 1,6 s | Alineación DTW (`-dtw`): el **final** de cada palabra queda a 0,06 s; el 90 %, a menos de 0,2 s |
| El modelo `small` entiende mal a una persona real («se tisa mano luego va estampado») | `large-v3-turbo` q5: 547 MB. Tardó 1,5 veces lo que dura la grabación en esta PC; **falta medirlo en el servidor** |
| Se saltea arranques fallidos y ruidos | Un tramo con sonido y sin palabras no entra en el corte. No volver a escucharlo: inventa («Gracias por ver el video») |
| Inventa palabras donde nadie habla, todas en el mismo instante | Se descartan por código |
| Escuchar el video ya cortado da mejor texto («se tiza a mano», puntuación) | Segunda escucha del corte para los subtítulos |
| Los subtítulos salen sin los acentos del voseo («compras», «tiras») | Corrección de ortografía que no pueda cambiar la palabra. En la prueba se corrigieron 5 a mano |
| La IA ubica mal la cara (dijo 0,45 y 0,40; era 0,55 y 0,47) | Medirla por código o marcarla en el editor. En la prueba se puso a mano |
| Una toma horizontal recortada a vertical pierde a la gente | Entera sobre fondo desenfocado (ya lo hace `editFraming`) |

**Sin probar:** otra persona, ruido de calle, música de fondo, grabaciones de más de 3 minutos.
