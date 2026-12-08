# Edición de video: pruebas previas (ADR 0037)

Un aviso vertical de 25 s de una casa en Ramallo, armado con material propio. Es una prueba: no se publica. Antes de seguir, leé `docs/PROGRESS.md` («Retomar acá») y `docs/decisions/0037-edicion-de-video.md`.

## Qué no está en git

| Falta | Cómo conseguirlo |
|---|---|
| `raw/c1.mov` … `raw/c6.mov` (los clips del operador, ~183 MB) | Copiarlos desde la PC de la fábrica o el celular, con estos nombres |
| `public/voice.mp3` | `pnpm voice` (gasta créditos de ElevenLabs, ~282 caracteres, y cambia los tiempos de `src/voice.json`) |
| `public/*.mp4`, `bed.wav`, la tipografía | Los rehacen `pnpm clips` y `pnpm music` |

Nombres de los clips:

| Nombre | Archivo original | Qué es |
|---|---|---|
| `c1` | `copy_E067094E-500E-4DB4-8AEB-0528D9204F34.mov` | Aérea de la casa, 76 s, horizontal |
| `c2` | `IMG_9612.MOV` | Fogata, 7 s, vertical HDR |
| `c3` | `IMG_9611.MOV` | Cortando leña, 16 s, vertical HDR (el golpe, en el segundo 7) |
| `c4` | `copy_C7911D34-1E23-4BE5-B6D8-72A80C5FC97B.mov` | Aérea acercándose, cielo azul, 19 s |
| `c5` | `copy_5447DF5A-26F5-4BFD-9D1F-AD67FF192A72.mov` | Aérea desde arriba, 19 s |
| `c6` | `copy_9FE5098B-3A50-46B7-9F90-842325414B0F.mov` | Casa de frente con humo, 4 s |

## Comandos

Desde esta carpeta, después de `nvm use` y `pnpm install`. Necesitan `ffmpeg` (con `zscale`) y el `.env` de la raíz.

```
pnpm voice               # voz de plan.json (ElevenLabs)
pnpm clips               # corta las tomas a 1080x1920 y arma src/timeline.json
pnpm music               # música propia (Python con numpy)
pnpm render              # out/casa.mp4
pnpm render --stills 2 9 # cuadros sueltos
pnpm ai-plan             # claude -p arma el plan solo, lo controla y corrige una vez (usa la suscripción)
pnpm check-v1            # solo el control, contra out/ai-plan-v1.json (no está en git)
```

Para dejar el volumen parejo, la entrega pasó por:

```
ffmpeg -i out/casa.mp4 -c:v copy -af "loudnorm=I=-14:TP=-1.5:LRA=11" -ar 48000 -c:a aac -b:a 192k out/casa-final.mp4
```

`plan.json` lo armó a mano la sesión de Claude Code; `pnpm ai-plan` no lo lee ni lo escribe.
