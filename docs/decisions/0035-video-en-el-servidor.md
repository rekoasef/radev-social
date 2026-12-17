# ADR 0035 — RAdev Studio corre en el servidor

- Fecha: 2026-12-03
- Estado: aceptada (pedido del operador; plan aprobado el 2026-12-03)
- Cambia el punto 6 del ADR 0029 («V1 corre en la notebook»).

## Contexto

El `video-worker` corría en la notebook (ADR 0029, punto 6) porque no se había medido un render en el servidor gratuito (2 OCPU ARM, 12 GB, sin swap). Tres problemas de esa decisión:

- **Disco.** En la PC de la fábrica, `C:` llegó a 5 GB libres (2026-12-03). Las imágenes del `video-worker` (2–3 GB por construcción, con Whisper) y los renders inflan los discos virtuales de Docker y de WSL, que no se achican solos, y el operador no tiene permisos de administrador para compactarlos.
- **Dos bases.** Cada PC (casa y fábrica) tiene su base: un video empezado en una no se sigue en la otra, y la rotación de formas solo ve los videos de esa base.
- **La notebook tiene que estar prendida** mientras se produce un video.

## Medición (2026-12-03)

La oficina de Render de producción, en el servidor, con los documentos de un video ya hecho (Anticitera, 1:45, los dos formatos) leídos de archivos y sin tocar la base, en un contenedor con baja prioridad de CPU y tope de 6 GB:

| | PC de la fábrica (Docker) | Servidor |
|---|---|---|
| 9:16 | 230 s | 515 s |
| 16:9 | 214 s | 483 s |
| Total | 7,4 min | 17 min (2,3×) |

- Memoria máxima: 2,4 GB. El panel de producción respondió en 0,05–0,24 s durante el render (0,04 sin render).
- Pasó `checkRenderQuality`. Comparado cuadro a cuadro con el render de la notebook: SSIM 0,988 (igual a la vista; la diferencia es ruido de compresión).
- La imagen arm64 se construye en el servidor en 3 min (1,95 GB).
- Un tope de CPU por debajo de 2 núcleos rompe el render: Remotion dibuja 2 cuadros a la vez (`concurrency: 2` en `remotion.ts`) y con `--cpus 1.5` se niega («Maximum for --concurrency is 1»).
- Proyección: un largo de 8 min (solo 16:9) tarda ~37 min, dentro de los 90 de la cola de Render.

## Decisión

1. **El `video-worker` corre en el servidor**, en `compose.prod.yaml` (sin el perfil `video`, que sigue en local). La notebook queda para desarrollar.
2. **Baja prioridad, no un tope de CPU:** `cpu_shares: 256` (los demás servicios, 1024). Usa los dos núcleos cuando están libres y cede ante la web, el worker social y Postgres.
3. **Tope de memoria de 6 GB** (sin swap): si el render se pasa, muere solo el `video-worker`, no Postgres.
4. **El backup a B2 no sube `media/videos/`.** Con ~100 MB por video, la capa gratis (10 GB) se llenaba en meses. El backup de un video sigue siendo el paquete que el operador descarga y sube a Drive (ADR 0029). *(2026-12-17: tampoco sube `media/edits/`, el material de «Editar mi material» (ADR 0037): originales en 4K, copias preparadas y livianas, cuadros y renders, cientos de MB por edición que con `rclone copy` quedarían en B2 para siempre aunque se borren del panel. Los originales los tiene el operador y el video final es su descarga. B2 tenía entonces ~448 MB de 10 GB, sin nada de `edits/`.)*
5. **`deploy.sh` limita la caché de construcción a 10 GB**: en el servidor había llegado a 68 GB.
6. Los videos de la base de la notebook no se migran (están publicados o eran pruebas).

## Consecuencias

- Un corto tarda ~17 min de render en vez de ~7, pero el video se produce con la notebook apagada y queda una sola base para casa y fábrica.
- `ELEVENLABS_API_KEY` pasa al `.env` del servidor.
- El worker social y el `video-worker` comparten la suscripción de Claude desde dos procesos: pueden coincidir dos `claude -p`, como ya pasaba en local con `pnpm dev`. Está aceptado.
- Los renders ocupan el disco del servidor (87 GB libres el 2026-12-03). Si hace falta, se borran los intermedios de los videos ya descargados.
- Si el servidor se queda corto (por ejemplo, con un largo por semana más cortos), se vuelve a la notebook levantando el perfil `video` en local: el código no cambia.

## Alternativas descartadas

- **Seguir en la notebook:** no resuelve el disco sin permisos de administrador.
- **Un tope de CPU (`cpus: 1.5`):** rompe el render (ver Medición). Bajar `concurrency` a 1 duplicaría el tiempo.
- **Un servidor más grande:** Oracle Always Free permite hasta 4 OCPU / 24 GB, pero cambiar la forma de la máquina es una operación aparte y no hace falta todavía.
