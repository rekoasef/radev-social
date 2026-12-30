# Arquitectura — RAdev Social

## 1. Estilo general

**Monolito modular + workers.** Un repo, una base de datos, tres procesos:

- **web**: lo que el operador ve y toca (panel, marcas, editor, calendario, revisión) y la ruta interna de render.
- **worker**: lo que trabaja solo en los carruseles (generar con IA, renderizar, publicar, sincronizar métricas).
- **video-worker** (RAdev Studio, ADR 0029): una cola por oficina del video. Corre en el servidor, con baja prioridad de CPU (ADR 0035, §14).

Postgres es la única fuente de verdad **y** el canal de comunicación: la web encola jobs (pg-boss), el worker los ejecuta. Sin llamadas HTTP de la web al worker, sin Redis, sin microservicios.

## 2. Entornos e infraestructura

Restricción de diseño: **costo cero**.

### Desarrollo (fases 0 a 3)
Todo local: Windows + WSL2 + Docker Desktop, con Docker Compose (`postgres`, `web`, `worker`). Se publica a mano con el adaptador `manual`. El repo vive en el filesystem de Linux de WSL.

### Producción (desde la Fase 4)
Opciones, en orden de preferencia:

1. **Oracle Cloud Always Free** — Ampere A1 (ARM), 2 OCPUs y 12 GB de RAM (límite vigente desde junio 2026). Capacidad no garantizada: puede requerir reintentos para crear la instancia.
2. **Máquina propia** (PC o notebook encendida) expuesta con **Cloudflare Tunnel** (gratis, sin abrir puertos). Requiere gestionar el DNS en Cloudflare (evaluar el impacto en Lumus, hoy en Vercel).
3. **VPS de hasta USD 5/mes**, priorizando la mayor RAM posible (idealmente ARM de 4 GB).

Requisitos: mínimo 2 vCPU y 4 GB de RAM para web + worker (Chromium) + Postgres. Todas las imágenes deben ser **multi-arquitectura** (`amd64` y `arm64`).

### Dominios
Subdominios de `gestorlumus.site` (dominio ya pago, comprado en Hostinger; Lumus corre en Vercel):
- `app.gestorlumus.site` → panel.
- `media.gestorlumus.site` → imágenes públicas (dominio a verificar en TikTok).

Los registros DNS se crean donde estén los nameservers del dominio (Hostinger o Vercel), sin tocar los registros de Lumus.

### Topología de producción

```
                         internet
                            │
                        ┌───▼───┐
                        │ Caddy │  HTTPS automático (Let's Encrypt)
                        └─┬───┬─┘
   app.gestorlumus.site   │   │   media.gestorlumus.site
                  ┌───────▼┐ ┌▼──────────────┐
                  │  web   │ │ volumen media │  PNG y assets públicos
                  └──┬───▲─┘ └───────▲───────┘
                     │   │ /render   │ escribe PNG
                     │   │ (interno) │
                  ┌──▼───┴───────────┴──┐
                  │       worker        │──► claude -p (suscripción Pro)
                  └──────────┬──────────┘──► OpenRouter (modelos gratuitos)
                             │                ──► TikTok, Telegram, Bluelytics
                  ┌──────────▼──────────┐
                  │ Postgres (+pg-boss) │
                  └─────────────────────┘
       + contenedor de backup: pg_dump + assets a R2/B2 (capa gratuita)
```

- El `video-worker` también corre acá (ADR 0035): `cpu_shares: 256` (cede ante los demás) y tope de 6 GB de memoria (el servidor no tiene swap). El backup a B2 no sube `media/videos/`: el backup de un video es el paquete que el operador descarga y sube a Drive.
- `web` se construye con `output: "standalone"`.
- `worker` incluye Node, Chromium (Playwright) y Claude Code CLI.
- Postgres **no** publica puertos; solo accesible en la red de Docker.
- Caddy bloquea `/render/*` desde afuera; la ruta además exige `X-Render-Token`.
- El worker llama a la web por la red interna: `http://web:3000/render/...`.
- Seguridad del servidor: SSH con llave o contraseña y fail2ban (ADR 0019), firewall 22/80/443, actualizaciones automáticas.

## 3. Monorepo

```
apps/
  web/
    app/(panel)/            lo compartido (ADR 0042): login obligatorio y barra de arriba (espacios, marca, Marcas, Ajustes)
      brands/               CRUD de marcas: identidad, assets, documentos, pilares, slots, IA
      settings/             ruteo de IA, límites, integraciones
      (carousels)/          espacio Carruseles: Inicio (/), review, posts (listado, editor, versiones), ideas, calendar, metrics
      (studio)/             espacio Estudio: videos (§14) y edits (§15)
    components/panel/sections.ts  los dos espacios y sus secciones (`panelSpaces`, `sharedSections`, `spaceOf`)
    app/render/             páginas de render (solo red interna)
  worker/
    src/jobs/               un archivo por job
    src/render/             Playwright + QA
packages/
  core/                     dominio puro (sin I/O)
    state-machine.ts        estados y transiciones de posts
    scheduling/             slots (`upcomingSlots`), zonas horarias (`zonedToUtc`), mezcla de pilares
  db/                       schema Drizzle, migraciones, queries, seed (lee seeds/brands)
  slides/
    schema/                 Zod: Slide, Carousel, ThemeTokens por preset
    frame/                  SlideFrame y zonas seguras
    presets/bold/           preset "bold" (estilo RAdev)
    presets/soft/           preset "soft" (estilo Lumus)
    templates/              un componente por tipo de slide (consumen el preset)
  ai/
    providers/claude-code/  ejecución aislada de claude -p
    providers/openrouter/   cliente HTTP
    router.ts               ruteo por tarea, respaldo, límites
    workspace.ts            arma el directorio temporal (prompt de sistema de la marca y prompt)
  publishers/
    types.ts                interfaz PublisherAdapter
    manual/ tiktok/
  video/                    (V1 de video, §14) schemas de las oficinas, controles, prompts, Commons, Remotion
apps/video-worker/          (V1 de video, §14) un job por oficina; corre en el servidor
seeds/brands/<slug>/        voice.md, pricing.md, cases.md, assets/ — datos iniciales
```

**Reglas de dependencia**: `core` no importa nada del repo. Los demás paquetes pueden importar `core`. `web` y `worker` importan paquetes, nunca entre sí.

## 4. Marcas como datos

Nada de una marca está en el código. Una marca es:

- **Identidad visual**: un `style_preset` (`bold` | `soft`) + `theme_tokens` (JSON validado con el schema Zod del preset).
- **Assets**: archivos subidos (logo, orbe, etc.), guardados en `MEDIA_DIR` y registrados en `brand_assets`. Los tokens los referencian por id; no se puede borrar uno en uso. Detalle en el ADR 0012.
- **Documentos**: voz, precios, casos y reglas, en Markdown, versionados en `brand_documents`.
- **Configuración**: pilares, slots, zona horaria, contacto (WhatsApp), topes de IA, objetivo de posts por día.

El **seed** (`pnpm db:seed`) crea RAdev y Lumus a partir de `seeds/brands/`. Después de eso, la base es la fuente de verdad y todo se edita desde el panel.

**Archivar vs. borrar**: marcas y pilares con posts se archivan (`archived_at`); desaparecen del panel y dejan de generar, pero conservan historial y métricas. El borrado definitivo solo se permite sin posts asociados.

**Pilares** (Marcas → Pilares, Fase 3, T9): el panel edita porcentajes enteros y la base guarda `target_share` de 0 a 1. **Los pilares activos suman siempre 100 %** (`checkPillarMix`, `packages/core/src/brands/pillars.ts`): la mezcla se guarda entera de una vez; un pilar nuevo entra con 0 %; un pilar sale (archivado o borrado) solo con 0 % y vuelve con 0 %. La `key` sale del nombre al crearlo y no cambia (la usan el contenido de los posts y la IA).

**Contacto** (Marcas → General, T9): `whatsapp_number` en formato internacional sin `+` (solo dígitos, 8 a 15, como lo toma `wa.me`) y `whatsapp_message_template`, que si existe tiene que llevar `{code}` (el código del post, para atribuir leads, RF-41) y ninguna otra variable. Reglas y armado del enlace en `packages/core/src/brands/contact.ts`.

## 5. Ciclo de vida de un post

La máquina de estados vive en `packages/core/state-machine.ts` y es la **única** forma de cambiar `posts.status`.

```
            ┌────────────── rejected (con feedback) ◄──────────┐
            ▼                                                  │
 [idea] → generating → rendering → in_review ──(approve)──► approved ──(schedule)──► scheduled
               │            │          │  ▲                                              │
               ▼            ▼          │  └── edición manual (nueva versión + re-render)  ▼
             failed      failed        └──(reject)─────────────────────────────────  publishing
               │                                                                        │   │
               └── retry ──► generating                                        published   publish_failed
                                                                                            │
                                                                            retry ──► publishing
```

Además, `rendering → generating` (`qaRegenerate`): una versión de IA que no pasa el QA del render vuelve a la IA (máx. 2, §7). Rechazar hace `reject` y `regenerate` en el mismo paso: `rejected` no se ve en el panel.

| Estado | Significado |
|---|---|
| `generating` | job de IA en curso (o esperando que se renueve un límite) |
| `rendering` | render + QA en curso |
| `in_review` | listo para revisar |
| `rejected` | rechazado con feedback; dispara regeneración |
| `approved` | aprobado, sin horario asignado |
| `scheduled` | aprobado y con horario; job de publicación encolado |
| `publishing` | publicación en curso |
| `published` | publicado |
| `publish_failed` | falló la publicación; reintentable |
| `failed` | falló generación o render (tras reintentos) |
| `archived` | descartado |

Invariantes con test obligatorio:
- No se llega a `scheduled`, `publishing` ni `published` sin haber pasado por `approved`.
- Editar un post `approved` o `scheduled` lo devuelve a `rendering` → `in_review`.
- Des-programar un post `scheduled` cancela su job de publicación.

**Programación (F4, T2)**: `posts.scheduled_at` es la **hora planeada** y `scheduled` quiere decir que el job `post.publish` está encolado. Editar un post programado le cancela el job pero conserva la hora; al aprobarlo de nuevo, si la hora no pasó, se programa solo (si pasó, se olvida y queda `approved`). Una hora por marca: índice único `(brand_id, scheduled_at)` sin contar archivados. El job, antes de publicar, confirma que el post siga `scheduled` para esa misma hora (`isPublishJobCurrent`), así un job viejo nunca publica. Reglas en `packages/core/src/scheduling/publish.ts`. El calendario (F4, T3) también mueve la hora planeada de posts que todavía se generan o revisan (`PLANNABLE_STATUSES`): no cambian de estado ni tienen job hasta que se aprueban.

Cada post tiene un **código público** corto e inmutable (`<prefijo de marca>-<número>`, ej. `RA-0142`, `LU-0031`) con el que se anotan los leads (Métricas → Leads).

## 6. Jobs (pg-boss)

Todos idempotentes (clave `singletonKey` derivada del objetivo), con reintentos y backoff.

| Job | Disparo | Qué hace |
|---|---|---|
| `ideas.generate` | manual / `slots.fill` (banco sin ideas para un pilar) | propone ideas desde pilares e historial (modelo gratuito por defecto) |
| `ideas.research` | cron semanal por marca | investiga temas del nicho con búsqueda web (Claude) |
| `carousel.generate` | manual, `slots.fill`, rechazo | idea → JSON validado → nueva versión |
| `slide.rewrite` | "Rehacer con IA" en el editor (clave `rewrite:<pedido>`) | reescribe una slide con la instrucción del operador, validada dentro del carrusel completo; deja una propuesta en `slide_rewrites` (el editor la consulta y el operador la usa o la descarta) |
| `art.generate` | tras generar o editar una versión cuyo look lleva imagen (clave `art:<versión>`) | genera las imágenes de portada y cierre con Cloudflare (ADR 0016), controla el fondo, las guarda y encola el render; nunca falla: sin imagen, el post sale con el diseño del look |
| `carousel.render` | tras generar o editar (o tras `art.generate`) | Playwright renderiza cada slide en 4:5, QA, guarda assets |
| `review.notify` | post entra a `in_review` (clave única, 5 min después o al terminar la ventana de generación) | un solo aviso por Telegram con los posts nuevos para revisar |
| `notify.send` | cualquier aviso guardado | envía una fila de `notifications` a Telegram (6 reintentos); una enviada no se reenvía |
| `post.publish` | `startAfter = scheduled_at`, clave `publish:<post>` | si el post sigue `scheduled` para esa hora (si no, se saltea) lo pasa a `publishing`: con TikTok conectado (activo y con `video.upload`) encola `tiktok.publish`; si no, queda para publicar a mano con aviso por Telegram |
| `tiktok.publish` | lo encola `post.publish`, clave `tiktok:<post>`; 4 reintentos desde 30 s | manda los JPEG a TikTok como borrador (`MEDIA_UPLOAD`), guarda el `publish_id` y consulta el estado hasta la bandeja (aviso por Telegram), publicado o fallido (ver §9) |
| `tiktok.confirm` | cron cada 5 min, clave `tiktok-confirm` | por cada borrador en la bandeja (publicación `inbox` con `publish_id`) consulta `status/fetch`: cuando trae el id público (el operador ya lo publicó desde la app) marca el post publicado con el link (de la primera página de `video.list`; sin `video.list` o si no aparece, sin link) y avisa por Telegram. A los 7 días sin publicar: `publish_failed` con el motivo y aviso. Sin borradores no llama a TikTok (ver §9) |
| `slots.fill` | cron cada 15 min; actúa solo **dentro de la ventana de generación** | llena los slots libres de los próximos 7 días respetando la mezcla (ver §7) |
| `data.refresh` | cron diario (19:00 de Buenos Aires; al arrancar el worker si no hay datos) o "Actualizar ahora" en Ajustes | snapshot de Bluelytics |
| `metrics.sync` | cron cada 4 h (Buenos Aires; al arrancar el worker si no hay métricas) o "Actualizar ahora" en Métricas, clave `metrics-sync` | por cada cuenta de TikTok conectada (con `video.list`): totales del día (`user.info.stats`), todos los posts con sus conteos (`network_posts` + fila del día en `post_metrics`), portadas descargadas a `media/metrics/tiktok/`, y vincula nuestros posts de los últimos 60 días con el suyo (id público que devuelve `status/fetch` para el borrador, o el link pegado al marcarlo publicado). Todo por upsert: correrlo dos veces no duplica (ADR 0018) |
| `tokens.refresh` | cron diario 04:30 (Buenos Aires) | renueva los tokens de cada cuenta `active`; si TikTok la rechaza, `reauth_required` + aviso "reconectá" (una vez por día); avisa 14 días antes de que venza el permiso (el refresh token dura un año); TikTok caído → sigue con las demás y reintenta |
| `backup.run` | cron diario | lo ejecuta el contenedor de backup |

**Jobs del video** (`video-worker`, §14; una cola por oficina, un video a la vez por cola): `video.research`, `video.sources`, `video.images`, `video.script`, `video.review` (hechos; T7) y `video.voice`, `video.render`, `video.package` (T8); `video.sweep` (cron cada 10 min) vuelve a encolar los videos trabados. Payload `{ videoId, stage, limitAttempt }`; un job de una etapa que el video ya dejó no hace nada (regla 8).

## 7. IA

### Proveedores

```ts
interface AIProvider {
  id: "claude-code" | "openrouter";
  generate<T>(task: GenerationTask<T>): Promise<GenerationResult<T>>;
}
// GenerationTask: tipo de tarea, marca, prompt, archivos de contexto, schema Zod, modelo, límites
// GenerationResult: data validada | error tipado (validation, rate_limited, provider_error), uso, duración
```

**Claude Code** (`claude-code`): ejecuta Claude Code headless con la suscripción Pro del operador.

```bash
claude -p \
  --output-format json \
  --json-schema '<JSON Schema derivado de Zod>' \
  --max-turns 3 \
  --system-prompt-file system-prompt.md \
  --tools "" \
  --model <modelo configurado para la tarea> \
  --no-session-persistence \
  --setting-sources project \
  --strict-mcp-config \
  < prompt.md
# ideas.research: --tools y --allowedTools "WebSearch,WebFetch", hasta 30 turnos
# con capturas (ADR 0024): --input-format stream-json --output-format stream-json --verbose
```

**Modo liviano (2026-09-29).** Las instrucciones de la marca **reemplazan** el prompt de sistema de Claude Code (`--system-prompt-file`) y el contexto de la tarea (`task.json`, `slides.md`, `recent-posts.json`…) va **dentro del prompt**, con el mismo formato que en OpenRouter (`packages/ai/src/inline.ts`). Sin herramientas (`--tools ""`), el modelo solo responde: 2 turnos, porque la salida estructurada usa una herramienta propia. El prompt entra por stdin (Linux corta cada argumento en 128 KB). Antes, el prompt de sistema y las herramientas de Claude Code pesaban ~27.000 tokens y se reenviaban en cada turno (4–8 turnos para leer los archivos): ~128.000 tokens de entrada por carrusel. Medido con el smoke: 982 tokens de entrada, 2 turnos, 1,9 s (antes, una tarea igual de chica: ~55.000 tokens, 3 turnos).

Verificado el 2026-09-24 con Claude Code 2.1.282 (Fase 3, T0):
- Se ejecuta con una lista de argumentos (sin shell): el JSON Schema va tal cual.
- `--max-turns` funciona aunque no aparece en `--help`: al pasarse devuelve `subtype: "error_max_turns"`.
- `--bare` **no sirve**: saltea el CLAUDE.md automático, pero en ese modo solo acepta `ANTHROPIC_API_KEY` (nunca lee el token OAuth de la suscripción). El aislamiento sale de ejecutar en la carpeta temporal; `--setting-sources project` y `--strict-mcp-config` evitan cargar ajustes, hooks y MCP del usuario.
- Sobre de salida (stdout, JSON): `is_error`, `structured_output` (objeto ya validado contra el schema), `result` (texto), `session_id`, `num_turns`, `duration_ms`, `usage`, `modelUsage` (nombre canónico del modelo), `total_cost_usd` (precio de lista; con la suscripción no se cobra), `terminal_reason`, `api_error_status`.
- **Errores**: salida con código 1 y el mismo sobre con `is_error: true`. Clasificar por `terminal_reason` y `api_error_status`, **no** por `subtype` (con un error de API queda en `"success"`). Ejemplos: modelo inválido → `terminal_reason: "api_error"`, `api_error_status: 404`; tope de turnos → `terminal_reason: "max_turns"`. El límite de uso de la suscripción se espera como `api_error_status: 429` (sin verificar: no se pudo provocar).

- **Autenticación**: `CLAUDE_CODE_OAUTH_TOKEN`, generado una vez con `claude setup-token` (consume de la suscripción Pro, sin costo extra). Alternativa: `ANTHROPIC_API_KEY` (pago por uso). **Nunca ambas definidas a la vez.**
- **Aislamiento**: por ejecución, `packages/ai/workspace.ts` crea `/tmp/radev-social/runs/<runId>/` (fuera del repo) y escribe:
  - `system-prompt.md` — las instrucciones de la marca armadas desde la base (voz + reglas + precios + casos): el `CLAUDE.md` de la tarea, pasado como prompt de sistema.
  - `prompt.md` — el prompt con los archivos de contexto adentro: `task.json` (idea, pilar, tipo de hook sugerido, feedback de rechazo, violaciones de QA), `recent-posts.json`, `winners.json`, `data.json` (según la tarea). `data.json` (`BrandData` de `packages/core/src/data`): `asOf`, `datasets` (series para `chart`) y `figures` (cifras ya escritas para `bigNumber`), armados desde el último snapshot de cada fuente de la marca.
  Claude Code se ejecuta con ese `cwd`, fuera de todo proyecto: no carga el CLAUDE.md de desarrollo. **Nunca se escribe un `CLAUDE.md` en el workspace**: se sumaría al prompt de sistema. El directorio se borra al terminar (se conserva si falló, para depurar).
- **Salida**: sobre JSON (`is_error`, `structured_output`, `session_id`, uso). Se valida otra vez con Zod.
- **Imágenes** (ADR 0024): una tarea con `images` manda por stdin **un mensaje** `stream-json` (cada imagen en base64 después de la línea "Captura `<id>`: <frase>", el prompt al final) y lee la respuesta como eventos: el sobre es el evento `type: "result"`, buscado parseando cada línea (el CLI no pone `type` primero). Mismos campos y errores que el sobre JSON. `prompt.md` del workspace guarda solo el texto.
- **Binario** (Fase 3, T4): `@anthropic-ai/claude-code` fijado (versión exacta) como dependencia de `packages/ai`; su script de instalación copia el binario nativo de la plataforma. Misma versión en desarrollo y en Docker, sin instalación global ni actualizaciones automáticas (`DISABLE_AUTOUPDATER=1`). Para cambiar de versión: subir el número en `packages/ai/package.json` y en las excepciones de `pnpm-workspace.yaml`.
- **Entorno del proceso**: `claude` recibe solo `PATH`, idioma, zona horaria, proxies y la credencial; nunca `DATABASE_URL`, `RENDER_TOKEN` ni otros secretos del worker. `HOME` y `CLAUDE_CONFIG_DIR` apuntan a `/tmp/radev-social/claude-home`, así en desarrollo no lee el `~/.claude` del operador (CLAUDE.md personal, skills, plugins).
- **Tiempo máximo**: 5 minutos por ejecución por defecto (`timeoutMs` de la tarea); al vencer, SIGTERM y a los 5 s SIGKILL. Un job cancelado (`signal`) corta igual.
- **Clasificación** (`packages/ai/src/claude-code.ts`): 429 o el texto "usage limit reached" → `rate_limited` (con el horario de reinicio si viene); `max_turns`, tiempo agotado, 5xx o salida ilegible → `provider_error` reintentable; 401/403 (credencial) y otros 4xx (modelo inválido) → `provider_error` no reintentable. Sin credencial, falla sin ejecutar; con las dos definidas, el proveedor no se crea.

**OpenRouter** (`openrouter`): API HTTP compatible con OpenAI, con modelos gratuitos.
- Sin herramientas: el contenido de los archivos de contexto se incluye en el prompt.
- Salida estructurada con el mismo JSON Schema; validación con Zod igual.
- **Nunca** se le envían datos privados (tokens, datos de clientes no publicables). Solo contenido destinado a ser público.
- La oferta de modelos gratuitos rota: los modelos se configuran desde el panel, nunca en código.
- **Solo modelos `:free`** (Fase 3, T5): el proveedor rechaza, sin llamar a OpenRouter, cualquier modelo cuyo id no termine en `:free` (regla 13). Un modelo pago solo se habilita a propósito (`allowPaidModels`). Además la cuenta no tiene saldo cargado: un modelo pago daría 402, nunca un cobro.
- **Pedido** (`packages/ai/src/openrouter.ts`): `POST /api/v1/chat/completions`. El `CLAUDE.md` de la marca va como mensaje de sistema; los demás archivos, con su nombre, en el mensaje del usuario junto con el JSON Schema en texto. Se pide `response_format: json_schema` (no estricto: el modo estricto no admite campos opcionales) con `provider.require_parameters: true`; si el modelo no lo soporta (404/400), se reintenta una vez sin él. El resultado siempre pasa por Zod. Tareas con herramientas (`ideas.research`) se rechazan. Tiempo máximo: 2 minutos.
- **Errores**: 429 → `rate_limited` (con `Retry-After` / `X-RateLimit-Reset`); 401 (key), 402 (saldo), 400/403/404 → no reintentables; 408, 5xx, errores dentro de una respuesta 200, respuesta cortada (`finish_reason: length`) o falla de red → reintentables.
- **Límites de la cuenta gratuita** (sin créditos comprados): 20 pedidos por minuto y **50 por día**. Además, cada modelo gratuito puede estar saturado: OpenRouter devuelve 429 "Provider returned error" aunque la cuenta tenga cupo. Conviene tener más de un modelo gratuito en el ruteo.

### Ruteo por tarea

Tabla `ai_routes` editable desde el panel. Valores iniciales:

| Tarea | Principal | Respaldo |
|---|---|---|
| `carousel.generate` | claude-code (modelo intermedio) | openrouter (modelo gratuito) |
| `ideas.generate` | openrouter (modelo gratuito) | claude-code |
| `ideas.research` | claude-code (con búsqueda web) | — |
| `caption.variants` | openrouter | claude-code |
| `metrics.extract` (capturas) | claude-code | — |
| `video.research`, `video.images`, `video.script`, `video.review`, `video.package` (ADR 0029) | claude-code (`sonnet`; el código fija el esfuerzo por oficina) | — |

Seed (Fase 3, T6): claude-code con `sonnet` y openrouter con `nvidia/nemotron-3-super-120b-a12b:free` (hasta la T13 era `nex-agi/nex-n2.5-pro:free`, que OpenRouter dio de baja); solo se cargan si la tarea no tiene ruta global. Se editan en **Ajustes → Ruteo de IA** (`/settings`), que por ahora edita solo las rutas globales; la tabla ya admite rutas por marca (`brand_id`), que ganan sobre la global (`resolveAiRoute`).

Reglas de una ruta (`checkAiRoute`, `packages/core/src/ai/routing.ts`; las aplican el panel y el servidor): modelo obligatorio; con openrouter, solo modelos `:free`; las tareas con herramientas o imágenes (`ideas.research`, `metrics.extract` y las cinco `video.*`) solo con claude-code; el respaldo no puede ser igual al principal.

Router (`packages/ai/src/router.ts`): prueba el principal y pasa al respaldo ante `rate_limited` o `provider_error` (cualquiera, también una credencial faltante), **nunca ante `validation`** (la respuesta llegó mal: se regenera con el mismo proveedor, T8), ni si el job se canceló. Devuelve todos los intentos para registrarlos. Si fallan los dos, decide el fallo más útil para el job: `rate_limited` (esperar y reintentar) antes que un error reintentable, y este antes que el resto; en empate, el del principal.

### Límites de uso

- **Límite del proveedor** (ej. ventana de Claude Pro agotada): el proveedor devuelve `rate_limited`. El router intenta el respaldo; si no hay respaldo, el job se reprograma con backoff creciente (15 min, 30, 60, 120 y después 240; `rateLimitDelayMs`, que espera al menos hasta el reinicio que informe el proveedor) y el post queda en `generating`. Si eso pone en riesgo un post programado en menos de N horas, avisa por Telegram.
- **Topes propios por marca**: máximo de generaciones por día y por mes (`brands.ai_daily_limit`, `brands.ai_monthly_limit`). Al alcanzarse, la generación automática se pausa y avisa; la manual pide confirmación. Cuentan solo las generaciones **exitosas de carruseles** (`carousel.generate`; los pedidos de ideas no, desde la T10), con el día y el mes en la zona horaria de la marca (`zonedPeriodStart`, `checkBrandAiQuota`). Vacío = sin tope; 0 pausa la generación. Se editan en Marcas → General.
- **Ventana de generación**: la generación automática (`slots.fill`) solo corre dentro de `settings.generation_window` (`{ enabled, start, end, timeZone }`, por defecto 02:00–07:00 de Buenos Aires y **apagada** hasta que el operador la active en Ajustes), para no competir con el uso del operador. Puede cruzar la medianoche.
- **Llenado (`slots.fill`, F4 T4)**: por marca activa, los horarios libres de los próximos 7 días con al menos 2 h de margen. Cada uno toma el pilar con más déficit (posts creados en los últimos 28 días más los planeados, contra el porcentaje objetivo; `pillarsByNeed`) que tenga una idea `new` en el banco (la suya o una sin pilar; la más vieja), y crea el post `generating` **planeado en ese horario** (`scheduled_at` + `slot_id`) desde la idea (la idea pasa a `used`); al aprobarlo se programa (§5). Si a algún pilar le faltan ideas, crea un pedido `ideas.generate` para el de más déficit (uno abierto por marca) y la pasada siguiente las usa. Topes: lo generado hoy y en el mes más lo que está `generating` (`fillBudget`). **Investigación semanal (F4 T5)**: en la misma pasada, cada marca a la que le toca (`researchDue`: ninguna `ideas.research` que haya funcionado o siga abierta en 7 días, y ningún intento en las últimas 24 h) recibe un pedido `ideas.research` (5 ideas, sin pilar ni foco). Resultado de la última pasada en `settings.slots_fill_last`, visible en Ajustes. Lógica pura en `packages/core/src/scheduling/fill.ts`.
- **Reintentos por QA**: máximo 2 regeneraciones automáticas; después queda `in_review` con las violaciones marcadas.
- Contexto mínimo: solo últimos posts y ganadores relevantes; `carousel.generate` sin búsqueda web.

### Vista de jobs (Fase 4, T8)

Ajustes → Cola de trabajos (`/settings/jobs`) lee `pgboss.job` con consultas propias de solo lectura (`packages/db/src/queries/jobs.ts`) y muestra pendientes, en curso, fallidos y recientes, cada uno con sobre qué trabaja y el motivo de la falla. "Reintentar" usa la API de pg-boss y solo aparece si repetir el job haría algo (`canRetryJob`, `packages/core/src/jobs-view.ts`); los de un post o un pedido de ideas ya marcado como fallido se reintentan desde el post o desde Ideas. No hay "Cancelar".

### Generación de un carrusel (Fase 3, T7)

"Generar con IA" (Nuevo post) crea el post en `generating` sin versión, con el pedido en `posts.generation_request`, y encola `carousel.generate`. El worker arma el workspace (`CLAUDE.md` de la marca, `task.json`, `slides.md` con la guía de plantillas, `recent-posts.json` con hook, look y secuencia de tipos de los últimos posts), pasa por la ruta de `carousel.generate`, registra cada intento y valida con `aiCarouselSchema` (pilares de la marca; `chart` y `bigNumber` solo si la marca tiene fuentes de datos: el dataset tiene que estar en `data.json` y la cifra, en sus `figures`; para una marca `studio`, `look` tiene que ser uno de los permitidos por `lookChoices`: los activos menos los de los 2 últimos posts; en una revisión, cualquiera de los activos: la IA mantiene el actual salvo que el feedback pida otro). OK → versión `ai` con su `generation_run_id`, `generationDone` y render. Respuesta mal armada → un reintento con los problemas como feedback. Límite → reprogramación con backoff (`generation_retry_at`). Error reintentable → reintento de pg-boss (2). Lo demás → `generationFailed`; el panel muestra los errores y "Reintentar generación".

Desde el **banco de ideas** (`/ideas`, T9), "Generar" abre Nuevo post con `?idea=<id>`: el formulario viene con el título y el ángulo (`ideaPrompt`) y el pilar de la idea. Al crear el post, la idea pasa a `used` en la misma transacción (`createGeneratingPost` con `ideaId`, que queda en `posts.idea_id`); si ya no estaba `new`, no se crea nada. Estados de una idea: `new` → `used` | `discarded`, y `discarded` → `new` (`packages/core/src/ideas/ideas.ts`); las descartadas no se borran.

### Capturas (ADR 0024)

- **Subida**: "Generar con IA" acepta hasta 4 capturas con su frase (solo marcas `studio`); `createGeneratingPost` las escribe en `media/<marca>/screens/` y las registra en `post_screenshots` en la misma operación (si el post no se crea, borra los archivos).
- **Generación**: `carousel.generate` y `slide.rewrite` las cargan (`loadScreenshots`; un archivo que falta se saltea con un aviso en el log), suman `screenshots.json` (id, frase, `device`), la sección Capturas de `slides.md` y una línea al prompt, y pasan las imágenes en `images` (las ve `claude-code`; OpenRouter, no). `aiCarouselSchema({ screenshots })` exige al menos una slide `screen` con ids del post (dos: un celular y una notebook).
- **Render**: `brandRenderContext(brand, postId)` suma las capturas del post a los assets (id → URL y tamaño): las usan el render del worker, la ficha y el editor. `screenComposition` elige el dispositivo por la proporción.
- **Medido** (Lumus, dos capturas, Claude): carrusel ~25.000 tokens de entrada y 45–64 s; rehacer una slide ~24.000 tokens y 4 s.

### Ideas con IA (Fase 3, T10)

- **Pedidos**: en `/ideas`, "Proponer ideas" (`ideas.generate`, modelo gratuito) e "Investigar temas" (`ideas.research`, Claude con `WebSearch` y `WebFetch`, hasta 30 turnos y 10 min). La web crea una fila en `idea_requests` (`queued`) con los parámetros (cantidad 3–8, pilar, foco) y encola el job con `singletonKey` `ideas:<id>`; no acepta otro pedido de la misma tarea mientras haya uno abierto. Se disparan **a mano**; la investigación semanal automática llega en la Fase 4. No cuentan para los topes.
- **Job** (`apps/worker/src/jobs/ideas-request.ts`): pasa el pedido a `running`, arma el workspace (`CLAUDE.md` de la marca, `task.json`, `recent-posts.json`, `existing-ideas.json` con las ideas del banco, también las descartadas) y valida con `ideaProposalsSchema` (`packages/ai/src/ideas.ts`): pilares de la marca (uno solo si el pedido lo fija), sin porcentajes ni montos en título o ángulo (`hasFigures`, regla 9), y en la investigación de 1 a 3 fuentes http(s) por idea. Descarta repetidas (`dropRepeatedIdeas`) y guarda las ideas (`source` `ai` o `research`, `sources`, `request_id`) **en la misma transacción que cierra el pedido** (`completeIdeaRequest`): un job repetido no agrega nada (regla 8). Respuesta mal armada → un reintento con los problemas; límite del proveedor → falla con aviso (es un pedido manual, no espera horas); error reintentable → reintento de pg-boss; si el último intento se rompe, el pedido queda `failed`. Cada intento va a `generation_runs` con `post_id` null.
- **Series**: quitadas (ADR 0020).
- **Rangos de precios**: en `carousel.generate`, cada rango de un `costBreakdown` (ítems y total) tiene que estar escrito en el documento de Precios de la marca (se compara sin mayúsculas, espacios ni tipo de guion). Si no, la respuesta se rechaza; con Precios vacío, ningún `costBreakdown` pasa (regla 9).

### Regeneración (Fase 3, T8)

- **Rechazo con feedback**: en la página de un post de IA en `in_review`, "Rechazar" pide qué cambiar (10 a 1.000 caracteres) y, en una transacción (`rejectAndRegenerate`), hace `reject` → `regenerate`, guarda `posts.rejection_feedback`, pone `posts.qa_regenerations` en 0 y encola `carousel.generate`. Mismo control de topes que "Generar con IA". Los posts armados a mano no se rechazan: se editan.
- **QA del render**: al terminar un render, `renderOutcome` (`packages/core/src/posts/regeneration.ts`) decide. Sin problemas → `renderDone`. Error de página o versión del editor con problemas → `renderFailed`. Versión de IA con problemas de QA y menos de 2 regeneraciones → evento `qaRegenerate` (rendering → generating), `qa_regenerations + 1` y `carousel.generate`. Con 2 → `renderDone`: queda `in_review` con los problemas marcados.
- **Qué recibe la IA**: si el post ya tiene versión, el workspace suma `previous.json` (la versión actual) y `task.json` trae `revision` con el feedback del último rechazo (mientras exista, vale para todas las regeneraciones del post) y los problemas del render de esa versión, descriptos por slide (`describeRenderProblems`). `recent-posts.json` excluye al propio post.

### Rehacer una slide (2026-09-29)

- En el editor, "Rehacer con IA" sobre la slide elegida, con una instrucción opcional (≤ 200 caracteres). La web crea una fila en `slide_rewrites` con el carrusel tal como está en el editor (aunque no esté guardado) y encola `slide.rewrite` (regla 5).
- El worker usa la ruta `slide.rewrite` (por defecto Claude, con el gratuito de respaldo), con el `CLAUDE.md` de la marca, `task.json` (slide, instrucción, reglas), `carousel.json` (sin los ajustes a mano) y `slides.md`. El cambio tiene que notarse: puede mantener el tipo, pero si la instrucción pide otro formato o más contenido del que el tipo admite, pasa al que corresponde. En marcas `studio`, `slides.md` suma la guía de composiciones del look del post (sin las que piden una imagen nueva, salvo que la slide ya la tenga), para que "se ve mal" cambie la estructura y no solo los textos. Portada y cierre siguen siéndolo.
- Si la respuesta es válida pero casi igual a la slide actual (`rewriteTooSimilar`: mismo tipo y composición, ≥ 75 % de las palabras en común), el worker pide **una** vez más con esa respuesta en `task.json` (`previousAnswer`); si ese segundo intento falla, guarda la primera.
- `aiSlideRewriteSchema` valida la slide **dentro del carrusel completo** con las reglas de `aiCarouselSchema` (límites, énfasis, precios, cifras reales) y devuelve como propios solo los problemas que causa la slide nueva. Un reintento con el feedback; al límite del proveedor falla con mensaje (es un pedido manual).
- El editor consulta el pedido cada 2,5 s y muestra la propuesta al lado: **Usar** (reemplaza la slide en el editor, sin sus ajustes a mano), **Otra vez** o **Descartar**. Nada cambia en el post hasta guardar. Probado con Claude: 9–12 s y ~12.000 tokens de entrada por pedido.

### Imágenes (ADR 0016, 0025, 0026)

- **Proveedor** (ADR 0025): Cloudflare Workers AI, `@cf/black-forest-labs/flux-2-klein-4b` (`packages/ai/src/images/cloudflare.ts`), 1024×1024, pedido como multipart. Tarda 15–36 s por imagen (espera máxima 90 s; `art.generate` vence a los 8 minutos). Gratis dentro del cupo diario (10.000 neuronas, ~105 por imagen). Tope propio: `ART_DAILY_CAP` = 60 por día.
- **Prompt**: la IA escribe en `art.cover` y `art.cta` un objeto en inglés (sin personas ni cosas con texto: lo controla Zod). `artPrompt` agrega siempre la dirección de foto editorial (objeto grande y entero, detalle de material), el fondo de la superficie de esa slide (`LOOK_ART`), el acento de la marca como color dominante del objeto y las reglas (sin texto ni personas).
- **Lugares** (ADR 0026): `artSlotsOf(look, slides)` dice qué imágenes pide el carrusel: portada y cierre siempre, `middle` si una afirmación tiene `photo` (con el fondo de la superficie de esa slide, `surfaces.ts`), y cuáles son escenas (`bleed`: `scenePrompt`, 1024×1280, sin control de fondo). `art.middle` es la descripción de la tercera imagen.
- **Flujo**: una versión cuyo look lleva imagen se guarda con `art.status = pending` (IA, editor, edición rápida, restaurar) y pasa por `art.generate` antes del render. Por cada lugar: reutiliza la imagen de otra versión del post si el prompt es idéntico (salvo "Generar imágenes nuevas"), si no genera, mide el brillo de los bordes en Chromium (oscuro ≤ 45, claro ≥ 210) y reintenta una vez si el fondo salió mal. Guarda en `media/<marca>/<post>/<versión>/art/<cover|cta|middle>.jpg` y deja el estado final (`ready`, `partial`, `skipped`, `failed`, con `note`). Siempre encola el render.
- **Render**: el render lee `post_versions.art` y pasa las URLs a la slide; el look la dibuja arriba (mezcla `screen` en oscuro, `multiply` con brillo en claro, grises en monocromo) en la capa "elemento gráfico" (ADR 0013).

### Registro
Cada ejecución queda en `generation_runs` con proveedor, modelo, uso, duración, turnos, estado y error. Cada `post_version` referencia su `generation_run`, para comparar rendimiento por modelo en el tablero.

## 8. Render

1. El worker abre `http://web:3000/render/<postVersionId>/<slideIndex>?format=4x5` con el token interno (hoy el único formato, ADR 0011).
2. La página carga el preset y los tokens de la marca desde la base, renderiza el `SlideFrame` y la plantilla al tamaño exacto, sin UI del panel.
3. Expone `window.__renderReady = true` cuando cargaron fuentes y assets.
4. **QA** en la página: desborde de texto (`data-qa="text"`), contenido fuera de la zona segura (`data-qa="content"`), fuentes cargadas. Devuelve violaciones.
5. Violaciones: si la versión vino de IA → regeneración con las violaciones como feedback (máx. 2); si vino de edición manual → error visible en el editor.
6. OK: PNG en `MEDIA_DIR/<brand>/<postId>/<versionId>/<format>/<index>.png` y, de la misma página, un JPEG (calidad 90, 1080×1350) en `<index>.jpg` para TikTok (el modo foto no acepta PNG), registrados en la misma fila de `assets`.

Render determinista: las decoraciones variables usan una semilla derivada del id del post.

## 9. Publicación

```ts
interface PublisherAdapter {
  network: "manual" | "tiktok";
  publish(input: PublishInput): Promise<PublishResult>;    // idempotente por (postId, network)
  checkStatus(externalId: string): Promise<PublishStatus>;
  refreshToken?(account: SocialAccount): Promise<SocialAccount>;
}
```

- `manual`: a la hora programada el post pasa a `publishing` con la publicación `pending` y espera; el operador lo publica a mano y marca "publicado" (el aviso por Telegram con link de descarga llega en la F4, T6).
- `tiktok`: Content Posting API, modo foto, `PULL_FROM_URL` desde `media.gestorlumus.site` (formato 4:5; verificar que la API lo acepte, ver ADR 0011). Antes de la auditoría: modo borrador a la bandeja.
- Instagram queda fuera de la v1; la interfaz ya lo contempla.

**Publicar en TikTok (F5 T6).** A la hora, `post.publish` elige TikTok si la marca tiene la cuenta `active` con `video.upload`; si no (sin cuenta, o hay que reconectarla), a mano como antes. `tiktok.publish` (`apps/worker/src/jobs/tiktok-publish.ts`): solo actúa si el post está `publishing` con la publicación de TikTok `pending`. Renueva el access token si vence en menos de 10 min (y una vez más si TikTok lo rechaza), arma las URLs `https://<MEDIA_DOMAIN>/<jpeg_path>` (si falta el JPEG de una versión vieja, lo hace del PNG con Chromium), manda título (hook, ≤ 90) y descripción (caption + hashtags, ≤ 4000) en modo `MEDIA_UPLOAD`, **guarda el `publish_id` antes de seguir** (un reintento sigue ese post, no manda otro) y consulta el estado cada 5 s (~2 min por corrida). `SEND_TO_USER_INBOX` → publicación `inbox`, el post sigue `publishing` y llega un aviso: el operador lo publica desde la app y `tiktok.confirm` (cada 5 min) lo marca publicado solo: el estado sigue diciendo `SEND_TO_USER_INBOX` pero trae `publicaly_available_post_id`, y con eso busca el link en `video.list` (`settleTiktokPublication`, idempotente; aviso con clave por post). "Marcar como publicado" queda como respaldo (publica la misma fila de TikTok). Un borrador que no se publica en 7 días pasa a `publish_failed` ("si lo publicaste, marcalo a mano"). `PUBLISH_COMPLETE` → `published`. Errores que reintentar no arregla (dominio sin verificar, límites de la cuenta, parámetros) → `publish_failed` con el motivo y aviso; los de permiso además dejan la cuenta `reauth_required`. Límite de TikTok, caída o fallo `internal` → reintento (con `internal` se olvida el `publish_id` y se manda de nuevo); sin reintentos, `publish_failed`. Un post `publish_failed` se puede publicar a mano (`retryPublish` → `publishDone`). Queda una ventana mínima de envío doble: morir entre la respuesta de TikTok y guardar el id. La renovación de tokens (acá y en `tokens.refresh`) pasa por `renewSocialAccountTokens`, que **bloquea la fila de la cuenta** mientras renueva: dos renovaciones a la vez no gastan el mismo refresh token (TikTok puede rotarlo); la segunda espera y usa el nuevo.

**Conectar la cuenta de TikTok (Login Kit, F5 T4).** Marcas → Canales → "Conectar TikTok": una Server Action guarda una cookie `tiktok_oauth` (httpOnly, `SameSite=Lax`, 10 min, solo `/api/tiktok`) con un `state` al azar y la marca, y redirige a TikTok con los scopes de `TIKTOK_SCOPES`. TikTok vuelve a `/api/tiktok/callback` (pide sesión del operador): se compara el `state`, se canjea el `code` por tokens (`packages/publishers/src/tiktok/oauth.ts`), se lee el nombre de la cuenta (`user.info.basic`; `username` pediría `user.info.profile`) y se guarda con `saveSocialAccount` (cifrado). El resultado vuelve como `?tiktok=` a Canales. Desconectar revoca el acceso en TikTok (si falla, igual borra) y borra la fila. La Redirect URI es `<BETTER_AUTH_URL>/api/tiktok/callback`: tiene que ser https, así que solo se prueba en producción. Esto corre en la web (solo llamadas HTTP; nada de IA ni Playwright).

## 10. Modelo de datos

Todas las tablas de contenido cuelgan de `brands`. Timestamps en UTC (`timestamptz`).

| Tabla | Campos principales |
|---|---|
| `brands` | id, slug, name, code_prefix (ej. `RA`), style_preset, theme_tokens (jsonb), timezone, posts_per_day_target (sin uso desde la F4: la cantidad sale de los horarios), ai_daily_limit, ai_monthly_limit, website (destino del cierre; gana sobre WhatsApp, ADR 0023), whatsapp_number, whatsapp_message_template, data_sources (text[]: fuentes de datos que usa su contenido, ej. `bluelytics`), archived_at footage_color (jsonb, nullable: el color con el que arranca cada edición nueva, ADR 0043, K3; migración `0049`) |
| `brand_assets` | id, brand_id, role (`logo` \| `hero` \| `decoration` \| `other`), path (relativo a `MEDIA_DIR`), mime, width, height (null en un SVG sin tamaño), size_bytes, created_at, updated_at |
| `brand_documents` | id, brand_id, kind (`voice` \| `pricing` \| `cases` \| `rules`), content (markdown), version, created_at — la versión vigente es la más alta |
| `content_pillars` | id, brand_id, key, name, description, target_share (0–1), goal (`reach` \| `trust` \| `sales`, null), hook_types (jsonb), guide, closing, avoid (ADR 0021), archived_at |
| `ideas` | id, brand_id, pillar_id (null: elige la IA), title, angle, source (`manual` \| `ai` \| `research` \| `recycled`), status (`new` \| `used` \| `discarded`), sources (jsonb: `{ title, url }[]`), request_id, created_at, updated_at |
| `idea_requests` | id, brand_id, task (`ideas.generate` \| `ideas.research`), params (jsonb: count, pillarKey, focus), status (`queued` \| `running` \| `succeeded` \| `failed`), error, idea_count, created_at, finished_at |
| `posts` | id, brand_id, public_code, idea_id, pillar_id, hook_type, status, current_version_id, scheduled_at (hora planeada), slot_id (horario de la marca del que salió; null si se eligió a mano), rejection_feedback, created_at, updated_at |
| `post_versions` | id, post_id, number, content (jsonb `Carousel`), schema_version, origin (`ai` \| `manual`), generation_run_id, review_notified_at (ya avisada por Telegram), datasets (jsonb: puntos de sus `chart` por `datasetRef`, congelados al guardarla), created_at |
| `post_screenshots` (ADR 0024) | id, post_id (cascade), position (0–3, única por post), path (`<marca>/screens/<archivo>`), mime, width, height, size_bytes, note (qué muestra, para la IA), created_at |
| `assets` | id, post_version_id, format (`4x5`; enum ampliable), slide_index, path (PNG), width, height, checksum, jpeg_path, jpeg_checksum (el mismo slide en JPEG para TikTok; null en versiones renderizadas antes de la F5 T5) |
| `schedule_slots` | id, brand_id, weekday (0 = domingo … 6), local_time (`time`, hora de pared en la zona de la marca), active, created_at. Única por marca, día y hora |
| `social_accounts` | id, brand_id, network (`tiktok`), external_id (TikTok: `open_id`), handle, display_name, scopes (text[]: los otorgados), access_token_enc, access_expires_at, refresh_token_enc, refresh_expires_at, status (`active` \| `reauth_required`), last_error, created_at, updated_at. Única por marca y red, y por red y cuenta (una cuenta no puede estar en dos marcas). Desconectar borra la fila |
| `publications` | id, post_id, network, status (`pending` \| `inbox` \| `published` \| `failed`; `inbox`: borrador en la bandeja de TikTok), external_id (TikTok: `publish_id`), url, error, attempts, published_at. Una por post y red |
| `ai_routes` | id, task, brand_id (nullable = global), provider, model, fallback_provider, fallback_model. Única por tarea y marca, con una sola global por tarea (`NULLS NOT DISTINCT`) |
| `generation_runs` | id, brand_id (null en un video sin marca), post_id (null en pedidos de ideas), video_id (CASCADE; `brand_id` o `video_id` tiene que estar), task, role (`primary` \| `fallback`), provider, model, status (`succeeded` \| `failed`), error_kind, error, input_tokens, output_tokens, cost_usd (nullable), duration_ms, num_turns, session_id, guides (jsonb: las guías del operador que leyó el pedido, `{id, version}`, ADR 0041; null si no lee guías), created_at. Una fila por intento |
| `notifications` | id, key (única: nunca se guarda ni se envía dos veces la misma), kind (`review` \| `publish` \| `failure` \| `limit` \| `cap` \| `test`), text, silent, created_at, sent_at, error |
| `settings` | clave/valor global: `generation_window`, `slots_fill_last` (resultado de la última pasada del llenado) |
| `data_snapshots` | id, source (`bluelytics`), as_of (fecha del dato), fetched_at, payload (jsonb, validado al bajarlo). Uno por fuente y día: otro refresh el mismo día lo reemplaza |
| `network_posts` (F6, ADR 0018) | id, brand_id, network, external_id (id del post en la red, texto), post_id (nuestro post, si es uno), caption, url, kind (`photo` \| `video`), cover_path, published_at, views, likes, comments, shares (últimos), metrics_at. Única por red y external_id; un post nuestro tiene a lo sumo uno por red |
| `post_metrics` (F6) | id, network_post_id, captured_on (día en la zona de la marca), captured_at, views, likes, comments, shares, saves (solo capturas o a mano), source (`api` \| `screenshot` \| `manual`). Única por post, fuente y día: la última lectura del día gana |
| `audience_snapshots` (F6) | id, brand_id, network, captured_on, captured_at, data (jsonb: `followers`, `following`, `likes`, `videos`; las capturas pueden sumar más), source. Única por marca, red, fuente y día |
| `leads` (F6) | id, brand_id, name, contact, channel, post_ref, network_post_id, status (`new` \| `talking` \| `client` \| `lost`), notes, created_at, updated_at |
| `leads` (F6) | id, brand_id, name, contact, channel, post_code, source_post_id, status, notes, created_at |
| Better Auth | `user`, `session`, `account`, `verification` |
| `videos` (RAdev Studio, ADR 0029) | id, brand_id (nullable), topic, title, language, voice_id, form (la forma de contar que fijó el operador; null = automática, ADR 0030), contribution («tu aporte», la opinión del operador; null = sin aporte, ADR 0031), length (`short` o `long`: un largo va por capítulos y solo en 16:9, ADR 0034; no cambia), formats (`9x16`, `16x9` o `both`: los formatos que eligió el operador; los viejos, `both`; no cambia; ADR 0039), style (el estilo de edición: rota solo y se puede cambiar hasta aprobar; los viejos, `archivo`; ADR 0040), stage (una etapa por oficina), paused_at, pause_reason, resume_at, failure (jsonb), rejection_note, approved_at. La etapa solo cambia con `transitionVideo` (regla 2) |
| `video_documents` | id, video_id, kind (`dossier` \| `sources` \| `images` \| `script` \| `review` \| `voice` \| `render` \| `package`), version, data (jsonb validado con Zod), schema_version, origin (`office` \| `operator`), generation_run_id. Versionados: una versión nueva nunca pisa la anterior |
| `video_done_topics` (migración `0039`) | id, topic (único), created_at. Temas que el operador marcó como hechos a mano |
| `video_idea_requests` (migración `0032`) | id, brand_id (nullable), mode (`generate` \| `research`), focus, status (`queued` \| `running` \| `succeeded` \| `failed`), error, ideas (jsonb: tema, gancho, fuentes), model, input_tokens, output_tokens, cost_usd (equivalente por API, migración `0034`), duration_ms, created_at, finished_at. Aparte de `ideas` (Social): un video puede no tener marca y no tiene pilar |
| `guides` (migración `0048`, ADR 0041) | id, title, work (`ideas` \| `script` \| `images` \| `package` \| `camera` \| `takes`), brand_id (nullable: sin marca, para todas; CASCADE), active, created_at, updated_at. El título, el trabajo y la marca cambian en el lugar |
| `guide_versions` (migración `0048`) | id, guide_id (CASCADE), version (única por guía), content (normalizado con `normalizeGuide`), created_at. Guardar un texto distinto crea una versión; la vigente es la más alta |
| `voices` | id, provider (`elevenlabs` \| `kokoro`), external_id, name, use, language, speed, is_default, active |
| `usage_events` | id, video_id, office, kind (`tts` \| `render` \| `download`), quantity, unit, duration_ms, data |

`hook_type`: `cost`, `warning`, `myth`, `comparison`, `question`, `data`, `story`, `howto`.

## 11. Seguridad

- Better Auth con GitHub + lista blanca `ALLOWED_EMAILS`.
- Tokens de redes cifrados con AES-256-GCM (`TOKEN_ENCRYPTION_KEY`, 32 bytes en base64): `packages/db/src/token-crypto.ts`, formato `v1.<iv|tag|cifrado>` con la red, la cuenta y el tipo de token como datos autenticados (un token no se puede cambiar por otro). Solo `queries/social-accounts.ts` los lee o escribe; el resto recibe `SocialAccount`, sin tokens. La clave no viaja en los backups: sin ella hay que volver a conectar las cuentas.
- `/render` bloqueado en Caddy y protegido con token interno.
- Postgres sin puertos expuestos. Firewall: 22 (llave o contraseña, con fail2ban), 80, 443.
- Uploads de assets: tipo detectado por el contenido y hasta 5 MB; solo PNG, JPEG, WebP y SVG. Los SVG se sirven con `Content-Security-Policy: sandbox` y se cargan con `<img>`, así que sus scripts no corren (ADR 0012).
- `/media` es público y de solo lectura: nombres imposibles de adivinar y nada fuera de `MEDIA_DIR`.
- Nunca loguear secretos, tokens ni `.env`.

## 12. Variables de entorno

```
DATABASE_URL
BETTER_AUTH_SECRET, BETTER_AUTH_URL, ALLOWED_EMAILS
GITHUB_CLIENT_ID, GITHUB_CLIENT_SECRET
CLAUDE_CODE_OAUTH_TOKEN          # o ANTHROPIC_API_KEY, nunca ambas
OPENROUTER_API_KEY
CLOUDFLARE_ACCOUNT_ID, CLOUDFLARE_API_TOKEN   # imágenes (ADR 0016); sin ellas, posts sin imagen
RENDER_INTERNAL_TOKEN, WEB_INTERNAL_URL=http://web:3000
MEDIA_DIR, MEDIA_BASE_URL        # MEDIA_DIR vacío = <repo>/media (local)
TOKEN_ENCRYPTION_KEY
TELEGRAM_BOT_TOKEN, TELEGRAM_CHAT_ID
TIKTOK_CLIENT_KEY, TIKTOK_CLIENT_SECRET   (F5)
ELEVENLABS_API_KEY               # voz del video (ADR 0027); solo la usa el video-worker
BACKUP_S3_ENDPOINT, BACKUP_S3_REGION, BACKUP_S3_BUCKET, BACKUP_S3_KEY, BACKUP_S3_SECRET, BACKUP_PASSPHRASE (cifra los volcados; ver infra/backup/README.md)
```

## 13. Stack y por qué

| Capa | Herramienta | Por qué |
|---|---|---|
| Lenguaje | TypeScript strict | Tipos compartidos entre web, worker y plantillas |
| Web | Next.js App Router | Panel, editor y `/render` en un solo lugar |
| Estilos | Tailwind | Mismo CSS en preview y render; tokens como CSS variables |
| UI | shadcn/ui | Componentes con Tailwind, copiados al código |
| Formularios | React Hook Form + Zod | Reutiliza los schemas del contenido y de los temas |
| Base de datos | Postgres | Datos y cola en un solo lugar |
| ORM | Drizzle | TypeScript puro, liviano, migraciones legibles |
| Cola | pg-boss | Jobs programados y reintentos sobre Postgres, sin Redis |
| Auth | Better Auth (GitHub) | Sucesor recomendado de NextAuth; sesiones en Postgres |
| Validación | Zod 4 | Valida la salida de cualquier IA; genera el JSON Schema |
| Render | Playwright | Chromium real: resultado idéntico al preview |
| IA principal | Claude Code headless | Suscripción Pro existente, sin costo extra |
| IA secundaria | OpenRouter | Acceso a modelos gratuitos con una sola API |
| Fechas | date-fns + date-fns-tz | Zona horaria explícita |
| Calendario | FullCalendar o propio con shadcn | Arrastrar posts entre slots |
| Notificaciones | grammY (Telegram) | Gratis, moderno y tipado |
| Íconos | Lucide | Trazo fino, coherente con las marcas |
| Tests | Vitest + Playwright Test | Dominio y flujos del panel |
| Lint/formato | Biome | Una sola herramienta, rápida |
| Monorepo | pnpm + Turborepo | Builds y tests ordenados con caché |
| Infra | Docker Compose + Caddy | Portable entre local, Oracle, máquina propia o VPS |
| DNS/HTTPS | Registros en el DNS de gestorlumus.site + Let's Encrypt | Sin costo |
| Backups | R2 o B2 (capa gratuita) | Fuera del servidor, sin costo |

Decisiones razonadas en `docs/decisions/`.

### 13.1 El recorrido del panel (Playwright, 2026-12-17)

`pnpm --filter @radev/web e2e` (`apps/web/playwright.config.ts`, `apps/web/e2e/`): un Chrome sin ventana recorre el panel como el operador y falla si algo se rompe.

- **Su propio mundo** (`e2e/env.ts`): un Postgres en memoria (PGlite servido en `127.0.0.1:55433` con `pglite-socket`, así la web se conecta como a cualquier Postgres), las migraciones, las tablas de pg-boss y datos de prueba (`e2e/fixtures.ts`: una marca, una edición a cámara y una de tomas en el editor, con videos de prueba hechos con ffmpeg). Nada del `.env` real: la web arranca con variables de prueba.
- **El login**: un usuario operador y su sesión en esa base, con la cookie firmada como la firma Better Auth (HMAC del token) con un secreto de prueba. No hay código de login para tests.
- **La web**: `next dev` en el puerto 3100 con `NEXT_DIST_DIR=.next-e2e` (Next permite un `next dev` por carpeta: así no choca con `pnpm dev`). **Sin worker**: lo que se encola queda en la cola y nada gasta IA ni voz.
- **Cada página que abre** falla si tira una excepción, un error en la consola o una respuesta 500 (`e2e/test.ts`), además de lo que mire cada recorrido. Lo guardado se mira en la base.
- Los archivos son `*.e2e.ts` (Vitest no los toma). Uno a la vez: comparten la base.
- Recorridos: todas las páginas del estudio; una guía de punta a punta; el editor a cámara (el reproductor carga, el color se guarda y queda, el de la marca se guarda y se saca, pedirle un cambio a la IA lo encola); la herramienta Color del de tomas.

## 14. Video (RAdev Studio, V1)

Alcance, tareas y criterio de aceptación: `docs/RADEV-STUDIO-REVISION.md` §7. Por qué este diseño: ADR 0029.

- **Formato documental**: imágenes de archivo de Wikimedia Commons con licencia libre, zoom lento, gráficos animados, subtítulos karaoke y voz de ElevenLabs (ADR 0027). Cada video dura 1,5–2,5 min y sale en Short (9:16), normal (16:9) o los dos, según lo que elige el operador en «Nuevo video» (ADR 0039; por defecto, solo Short). `formatsFor(video)` de `packages/core` decide qué formatos se dibujan, se miran, se renderizan y se empaquetan: un solo Short no tiene capítulos ni descripción normal.
- **Estilos de edición (ADR 0040):** `videos.style` cambia color, entrada de las escenas, zoom, subtítulos y carteles (`packages/video/src/render/styles.ts`), nunca los tiempos. `nextVideoStyle` (`packages/core`) da a cada video nuevo el que hace más que no se usa. `changeVideoStyle` lo cambia en el escritorio del guion (se dibujan de nuevo los cuadros) o en el del video (evento `changeStyle`, vuelve a Render); la voz no se toca y Publicación reutiliza lo que ya escribió si el guion y los formatos son los mismos (`basis` del paquete) y no hay nota del operador.
- **Oficinas**: una línea de montaje fija. Cada oficina es una cola de pg-boss del `video-worker` que lee el documento vigente de la anterior y guarda el suyo en `video_documents`, validado con Zod (regla 4):
  ```
  Investigación → Fuentes → Guion → Imágenes → Verificación de hechos → [operador: guion]
    → Locución → Render → Publicación → [operador: video] → Descarga (ZIP)
  ```
- **Etapas**: máquina de estados en `packages/core/src/videos`; solo `transitionVideo` escribe la etapa (regla 2). Pausa y falla van como condición aparte, no como etapas.
- **Dónde corre**: en el servidor desde el 2026-12-03 (ADR 0035; antes, en la notebook). Un corto en los dos formatos tarda ~17 min de render ahí (7,4 en la PC de la fábrica). En local sigue el perfil `video` para desarrollar. El backup es el paquete que el operador descarga y sube a Drive.
- **IA**:
  - `video.research` usa WebSearch y WebFetch, la misma excepción que `ideas.research` (ADR 0005).
  - `video.images` y `video.review` reciben las imágenes como visión (ADR 0024).
  - Todo número que se ve o se dice tiene que estar en el dossier (regla 9, controlado en código).
  - Corre un solo `claude -p` a la vez dentro del `video-worker`.
- **Render**: Remotion renderiza el video entero (sin clips por escena) con un Chrome propio, en las dos medidas. Lo usa solo el `video-worker`; la web nunca renderiza (regla 5).
- **Archivos**: en `media/videos/<id>/`. La web sirve los MP4 con `Range` (`/media/videos/…`, con `ETag` porque un re-render pisa el archivo) y arma el ZIP del paquete por streaming (`/videos/<id>/download`, solo aprobado), más `creditos.txt`:
  ```
  <slug>/short/video.mp4 · miniatura.png · descripcion.txt
  <slug>/normal/video.mp4 · miniatura.png · descripcion.txt
  ```
- **Tablas nuevas**: `videos`, `video_documents`, `voices` y `usage_events`. Además, `generation_runs.video_id`. Detalle en REVISION §7.3.
- **Lo que el estudio muestra además de la etapa** (T12, migración `0030`). Es solo información: nada decide a partir de esto y un error al guardarlo no frena la oficina.
  - `videos.progress`: lo que hace la oficina ahora (inicio, intento, porcentaje del render, problemas del intento anterior). Se limpia al cambiar de etapa.
  - `generation_runs.check_problems`: por qué una respuesta bien formada no pasó los controles.
  - `usage_events` con `kind = office`: cuánto tardó cada corrida de una oficina y cómo terminó.
  - `usage_events` con `kind = return` (migración `0031`): cada rechazo del operador, en la oficina que tiene que rehacer, con su nota. Lo escribe `transitionVideo` en la misma transacción.
  - `usage_events.data.quota` en cada locución: los créditos de ElevenLabs que quedan a ese momento (la web no tiene la credencial).
  - `voices.preview_url`: la muestra de cada voz, que el worker guarda al arrancar (no gasta créditos).

### 14.1 `video-worker` por dentro (T7, diseño del 2026-11-25)

**Una cola por oficina.** Los nombres van en `core` (`VIDEO_JOBS`), igual que `JOBS`: `video.research`, `video.sources`, `video.images`, `video.script`, `video.review` (T7) y `video.voice`, `video.render`, `video.package` (T8). Payload: `{ videoId, stage, limitAttempt }`. Cada cola tiene su propia tarjeta en el estudio, con lo que tiene en cola, lo que está haciendo y lo que falló (los datos salen de pg-boss).

**El "corredor" de oficinas** (`src/runner.ts`) es lo único que conoce la línea de montaje. Cada oficina es una función `run(ctx, video) → { document, extra? }` que no sabe de colas ni de etapas. El corredor:
1. **Guarda la regla 8.** Lee el video. Si su etapa ya no es la del job (un job repetido o viejo) o `canRunOffice` dice que no (pausado, con falla), termina sin hacer nada. Una pausa por límite que ya venció se levanta acá.
2. **Corre la oficina.** Las que usan IA pasan por el **candado de IA** (`src/ai-lock.ts`): un semáforo en memoria que deja un solo `claude -p` a la vez en todo el proceso, sin importar cuántas colas trabajen. Commons, la descarga de fuentes y el render no lo usan.
3. **Guarda y avanza en una sola transacción:** `addVideoDocument` + `transitionVideo(officeDone)`. Si el proceso se corta en el medio, no queda un documento sin avanzar ni un avance sin documento.
4. **Encola la oficina siguiente** después del commit, si la nueva etapa es de trabajo. Si ese envío se pierde, el **barrido** (`video.sweep`, cron cada 10 min) vuelve a encolar los videos en etapa de trabajo sin job activo. Los duplicados no hacen daño: cada cola trabaja de a uno y el paso 1 frena al segundo.
5. **Límite de Claude** (`rate_limited`): `pauseVideoById(provider_limit, resumeAt)` con la espera de `rateLimitDelayMs(limitAttempt)` (15 min → 4 h). Encola el mismo job con `startAfter = resumeAt` y `limitAttempt + 1`, y termina **sin error**: no gasta reintentos de pg-boss.
6. **Otras fallas.** Una excepción la reintenta pg-boss (`retryLimit` por cola). En el último intento, `recordVideoFailure(stage, mensaje, retryable)`. Una salida de la IA que no pasa los controles después de los intentos internos de la oficina cuenta como falla: "Reintentar" la vuelve a correr.

**Cada intento de IA** va a `generation_runs`, con `video_id`, `brand_id` (el del video o null) y la tarea `video.*`. El documento guarda el id de la corrida que salió bien. Las rutas (`ai_routes`) dicen modelo y proveedor; el esfuerzo lo fija el código por oficina:

| Oficina | Esfuerzo | Turnos | Tiempo máx. | Intentos internos |
|---|---|---|---|---|
| Investigación | low | 40 (WebSearch + WebFetch) | 15 min | 2 (un dossier con datos de prueba se pide de nuevo) |
| Guion | low | 3 | 10 min | 4 (con los errores de `checkDraft`) |
| Imágenes (curaduría por texto) | low | 2 | 5 min | 1 |
| Imágenes (elegir mirando) | low | 3 | 10 min | 3 (con los errores de `checkScript`; las imágenes en todos) |
| Verificación de hechos | medium | 5 | 8 min | 1 |

Para eso, `GenerationTask` suma `effort?: "low" | "medium" | "high"`, que `claude-code` pasa como `--effort`. Medido en V0-8: con `low` un guion tarda 28–88 s; sin él, ~181 s.

**Las oficinas de T7:**
- **Investigación:** `RESEARCH_RULES` (pasa a `packages/video/prompts.ts`) + `task.json` con el tema y para qué es (video de 1,5–2,5 min, 20–30 hechos). El resultado pasa por `dossierSchema` y `checkDossier`.
- **Fuentes:** solo código. Baja cada URL del dossier (20 s de tiempo máximo, User-Agent genérico), saca el texto y mide cuánto del `excerpt` está en la página (grupos de 5 palabras) y si están los números. Deja `sources`: por hecho, `textual`, `casi`, `no está` o `sin página`. **En V1 es informativo:** el operador lo ve en su escritorio. Después de 5 videos se decide si los hechos no verificados dejan de pasar al guion. Las funciones puras van en `packages/video/sources.ts`.
- **Guion (ADR 0032):** recibe solo el dossier compacto y, si hubo un rechazo, la nota del operador con el guion anterior. Declara la pregunta que contesta (`question`), lo que se aprende (`takeaway`) y, en cada escena, qué se tiene que ver (`shot`). Pasa por `draftSchema` y `checkDraft`, con hasta 4 intentos. Las palabras de `highlight` se normalizan. Queda el documento `draft` y se pone el `title` del video.
- **Imágenes (ADR 0032):**
  1. `buildScenePools` busca en Commons lo que pide cada escena, más las imágenes de los artículos de Wikipedia del caso.
  2. La IA elige por texto qué bajar (`curatedHits`).
  3. Se baja cada imagen a `media/videos/<id>/images/iNN.jpg`, con una copia de 640 px (`.small.jpg`, ffmpeg) y su dirección (`.source`). Una imagen que ya está en la hoja conserva su `id`.
  4. La IA, mirando las imágenes, pone una en cada escena con su encuadre (`assignmentSchema`); el código arma el guion (`applyAssignment`) y lo controla con `checkScript`.
  5. Quedan los documentos `images` (`{ candidates }`) y `script`.
- **Formas de contar (ADR 0030):** el guion declara `form` (`cronologia`, `misterio`, `contraste`, `despues`) y cada escena su `beat`. La oficina usa `videos.form`; sin ella, una devolución conserva la forma del guion rechazado (sin forma = `cronologia`) y un guion nuevo no repite las de los 2 últimos videos cortos con guion (`recentScriptForms`; un largo no tiene forma, ADR 0034). Los controles están en `packages/video/src/forms.ts`; los que dependen de la elección o de los carteles `nombre` corren solo en Guion, para que la Verificación pueda sacar un cartel engañoso.
- **Videos largos (ADR 0034):** `videos.length = 'long'`. Investigación arma primero el índice (`outline`: la pregunta del video y la de cada capítulo, con búsqueda web corta) y después un dossier por capítulo; el código los junta (`mergeDossiers`: hechos renumerados, `dossier.outline` y `dossier.chapters` con los hechos de cada uno). Guion escribe un capítulo por pedido (`LONG_SCRIPT_RULES`, `chapterDraftSchema`, `checkChapter`: el largo de cada capítulo sale de `chapterCharacters`) con sus hechos (`chapterDossier`), el índice y lo que dicen los anteriores, y los junta (`joinChapters`: una lista de escenas y `chapters` con la escena donde empieza cada uno). Un guion con `chapters` es largo para `checkScript`: sin forma, 4.500 a 7.000 caracteres, el aporte en una escena de cada uno de los dos últimos capítulos. Cada parte terminada se guarda en `media/videos/<id>/long/<nombre>.json` con la huella de lo que recibió (`offices/checkpoint.ts`): un corte sigue desde ahí. Imágenes busca, cura, baja y asigna por capítulo (hasta 36 descargas cada uno, con los artículos de Wikipedia de los hechos de ese capítulo): a cada capítulo se le ofrecen sus imágenes y las que los anteriores bajaron y no usaron, nunca una ya usada (`checkImages` por capítulo). La Verificación mira hechos y cuadros por capítulo (solo 16:9: `formatsFor`). Locución hace una toma por capítulo (`voice/c<n>/`, huella por capítulo, `voice/takes.json` mientras tanto); la voz propia, una grabación por capítulo (`own/c<n>/`), todas o ninguna. Render: solo 16:9, con el cartel de cada capítulo (número y título, arriba a la derecha, segundos 0,3 a 3,8 de su primera escena: `ChapterCard`). Publicación: la IA propone todo menos los capítulos (`longPublicationSchema`), que salen del guion (`scriptChapters`); una descripción y una miniatura 16:9. El paquete trae solo `normal/`.
- **«Tu aporte» (ADR 0031):** el operador lo escribe en el escritorio del guion y viaja con la devolución (`videos.contribution`). El guion lo pone en 1 o 2 escenas con `beat: "aporte"` (ni la primera ni la última, en primera persona, sin datos fuera del dossier), que no cuentan en las proporciones de la forma. La Verificación las recibe marcadas como opinión y una corrección que les saque la primera persona se descarta. El código dibuja el cartel «Opinión» en el video y en el cuadro (arriba a la izquierda en 9:16, abajo a la izquierda en 16:9).
- **Verificación de hechos:** `reviewSchema` y `applyFixes`. Deja el documento `review` (lo aplicado y lo rechazado) y una versión nueva de `script` si algo cambió.

**La voz del operador (ADR 0033).** En el escritorio del guion sube un audio (`POST /videos/<id>/recording`, una ruta porque no entra en una Server Action). Queda en `own/` con `upload.json`; la cola `video.recording` lo escucha con Whisper y deja `own/recording.json` (palabras con tiempos). La web y Locución emparejan eso con el guion vigente (`alignRecording`, `packages/video/src/recording.ts`), así que editar el texto después se vuelve a controlar solo. Con `upload.json`, Locución no llama a ElevenLabs (documento `voice` con `model: "own"`).

**Escuchar una grabación (ADR 0037, C1).** `apps/video-worker/src/whisper.ts` corre ffmpeg y `whisper-cli` (modelo `large-v3-turbo` q5 con `-dtw`, en la imagen de Docker); la lógica, sin I/O, está en `packages/video/src/transcript.ts`. ffmpeg marca los silencios según el volumen de la propia grabación, lo que queda son **tramos de sonido**, y cada palabra de Whisper se pone en su tramo. Se descartan las palabras sin sonido y las inventadas (tres o más en el mismo instante). Un tramo sin palabras es un ruido o un arranque fallido. `transcribe` devuelve los tramos (videos a cámara); `listen`, solo las palabras (audio propio de una edición y voz del operador). En el servidor tarda 4,4 veces lo que dura el audio y usa 1 GB de memoria (medido el 2026-12-14).

**Sumar una imagen de Commons (T12).** Desde el escritorio del guion, el operador pega la dirección o el nombre de un archivo. La web lo valida (`commonsTitle`) y encola `video.pin` `{ videoId, title }`; el worker (`pin.ts`) lo busca, controla licencia y tamaño, lo baja, hace la copia chica y guarda una versión nueva de `images` (`origin: operator`). No es una oficina: no toca la etapa, y solo corre si el video está en `script_review`. Repetido, no duplica (regla 8). El resultado queda como salida del job, que la pantalla consulta cada 2 s.

**Recreación con IA de una escena (ADR 0036).** En «Cambiar» de cada escena, el escritorio del guion muestra un prompt para ChatGPT (`recreationPrompt`, plantilla en código, sin IA) y deja subir la imagen que salió. La ruta `/videos/[id]/recreation` (no una Server Action: el archivo puede pesar hasta 15 MB) controla extensión y peso, guarda el archivo en `media/videos/<id>/own/recreations/` y encola `video.recreation` `{ videoId, file }`. El worker (`recreation.ts`) la mide (al menos 800 px de ancho), hace la copia chica y suma una candidata con `recreation: true` cuyo archivo es la misma subida (así, repetido, no duplica). Cuando termina, la pantalla la pone en la escena con `editSceneAction`. El crédito en pantalla dice «Recreación con IA», la descripción lo avisa, `creditos.txt` las lista aparte y el escritorio del video recuerda declararlo en YouTube.

**Escritorio del guion (T12).** Cada cambio viaja con la versión del guion que el operador estaba mirando (`saveOperatorScript` y `decideScript` bloquean el video y la comparan): una pestaña vieja no pisa ni aprueba nada. Una edición pasa por `editScene` (`packages/video`), que la acepta solo si no suma errores de `checkScript`. La voz se encola únicamente después de que la etapa cambió.

**Escritorio del video (T12).** La decisión viaja con la versión del documento `package` que el operador miró (`decideVideo`). Se puede volver al escritorio del guion (`returnToScriptDesk`: sin IA; Locución reutiliza la toma si la narración no cambió), devolver a Render (rehace Render y Publicación con lo mismo), a Locución (graba otra toma aunque el texto no haya cambiado: en la etapa `voicing`, una nota de rechazo significa eso) o a Guion. Un video aprobado se puede reabrir, y la descarga se cierra hasta aprobarlo de nuevo.

**Controles de imagen (2026-11-26, `docs/VIDEO-CALIDAD.md`).** Guion declara `exact` en cada escena (si es `false`, el pie es obligatorio); el código saca los carteles `nombre` que el título o la descripción de la imagen no respaldan (Guion, Verificación y al cambiar la imagen en el escritorio); la miniatura no puede usar una imagen que no es el hecho. Locución normaliza la voz a −14 LUFS.

**Fuentes con la página real (2026-11-26).** Fuentes baja cada página del dossier (hechos y citas). Lo que no aparece textual lo busca una IA sin herramientas (`video.sources`, `SOURCES_RULES`) en el texto real, de a partes de 30.000 caracteres (`pageChunks`); devuelve de 1 a 3 frases y lo que la página no dice (`foundQuotesSchema`), y el código comprueba cada frase (`quoteOnPage`). El documento `sources` guarda `quote`, `differs` y `checked`. Guion y Verificación reciben `usableDossier`: la frase real en `excerpt`, la aclaración en los respaldados a medias y sin los que su página no dice (si quedan al menos el 60 % y 8). Migración `0033`: la tarea `video.sources`.

**Imágenes del artículo del caso (2026-11-26).** Antes de las búsquedas, la oficina de Imágenes lee las imágenes de los artículos de Wikipedia más citados por el dossier (`dossierArticles`, API de Wikipedia `prop=images`, después Commons por título con el mismo filtro de licencias y 400 px de mínimo). Entran siempre y primero (`article` en la candidata); la curaduría suma el resto, hasta 46.

**Cuadros de cada escena (2026-11-26).** La Verificación tiene dos miradas: la de texto y la de cuadros. Para la segunda, el `video-worker` dibuja con Remotion la composición `frame` (un cuadro fijo por escena y formato, JPEG a media resolución, en `media/videos/<id>/frames/<clave>-<formato>.jpg`; la clave es un hash de lo que se ve, `frameKey`) y una IA con visión los revisa con `FRAME_RULES`. Sus correcciones pasan por `applyFixes` sin narración ni cita. El escritorio del guion muestra esos cuadros; editar una escena encola `video.frames` `{ videoId }` (una por video a la vez), que dibuja los que faltan. Una escena con `whole: true` muestra la foto entera sobre una copia desenfocada (`showsWhole`, `render/framing.ts`).

**Ideas para un video nuevo (2026-11-26).** "Proponer ideas" (`video.ideas`, sin herramientas) e "Investigar temas" (`video.ideas.research`, `WebSearch` y `WebFetch`, hasta 30 turnos y 10 min). La web crea la fila en `video_idea_requests` (uno abierto por botón; uno de más de una hora se da por perdido) y encola `video.ideas` `{ requestId }`; el worker (`ideas.ts`) suma las notas de la marca si la hay, le pasa los temas ya hechos o propuestos para que no repita, valida con `videoIdeasSchema` (un reintento si viene mal), comparte el candado de IA con las oficinas y cierra el pedido en un solo update (regla 8). El consumo queda en la fila y suma al total del día del estudio (no va a `generation_runs`, que exige marca o video). Cada botón tiene su ruta en Ajustes → Ruteo de IA. Medido: proponer, 3.000 a 10.000 tokens y 10–25 s; investigar, ~53.000 tokens y 70 s.

**Temas ya hechos (2026-12-08).** Cuentan como hechos los videos no descartados (tema y título) y lo anotado a mano en `video_done_topics`. «Nuevo video» no muestra las ideas que coinciden y el worker las descarta de cada respuesta nueva. La coincidencia es por palabras (`isSameTopic` en `core/videos/done-topics.ts`), no por texto exacto; la misma historia sin palabras en común no se detecta, y para eso está «Ya lo hice» en cada idea.

**Control de parecido (ADR 0038, 2026-12-10).** `packages/video/src/similarity.ts`, sin I/O: `videoFingerprint` arma la huella de un video (título publicado, forma y papeles, primera y última narración, textos y etiqueta de la miniatura, gancho, páginas de Commons usadas) y `checkSimilarity` la compara con los últimos 10 del canal (de a pares y patrones de más de la mitad). Los datos salen de `listChannelVideoDocs` / `getChannelVideoDocs` (`packages/db`): el último `script` o `draft`, la `publication` del `package` y el mapa id → página de `images` armado en SQL, sin traer el documento entero. La web (`lib/video-similarity.ts`) lo muestra arriba de los dos escritorios (`SimilarityNotes`), contra los videos creados antes; solo avisa. El worker le da a Guion y Publicación los últimos 6 por `ctx.recentVideos()` (`recentScriptsOrder`, `recentPackagesOrder`), solo en el primer pedido.

**Lo que no está en el proceso:**
- Avisos por Telegram: fuera de V1.
- El candado entre procesos: el worker social y este corren en el servidor como dos procesos y comparten la suscripción; pueden coincidir dos `claude -p` (igual que con `pnpm dev` en local), y está aceptado.
- El logger es una copia del de `apps/worker`: los apps no se importan entre sí (regla 1). Si aparece un tercer uso, pasa a un paquete.

**Tests.** El corredor recibe sus dependencias (el almacén de videos, el ruteo, el envío de jobs y el reloj), así se prueba con dobles en memoria: regla 8, pausa por límite, falla en el último intento, encolado de la siguiente oficina y candado de IA. Cada oficina se prueba con un `router` falso y respuestas guardadas. La prueba de punta a punta con Claude de verdad es T9.

### 14.2 Guías del operador (ADR 0041)
Su criterio, por escrito, para un trabajo: lo lee la IA en cada pedido de ese trabajo, **después** de las instrucciones de la plataforma, que mandan si se contradicen.
- **Datos:** `guides` y `guide_versions` (§ tablas). Dominio en `packages/core/src/guides` (`GUIDE_WORKS`, límites: 3.000 caracteres por guía y 6 activas por trabajo, `normalizeGuide` saca el encabezado de una `SKILL.md`); consultas en `packages/db/src/queries/guides.ts` (`activeGuidesFor`: activas, de ese trabajo, para todas las marcas o para la del video, primero las generales).
- **En el pedido:** `AiRequest.guides` dice el trabajo; `runOwned` (`apps/video-worker/src/ai.ts`) agrega las guías al final del `CLAUDE.md` del pedido con `withGuides` (`packages/video/src/guides.ts`: «# Guías del operador», que dice que mandan las reglas de arriba, los números y los hechos) y guarda en cada fila de `generation_runs` cuáles leyó y en qué versión. Las ideas (`ideas.ts`, sin `runOwned`) las leen por `IdeasDeps.guides`.
- **Qué pedidos las leen:** las ideas, el guion (corto y cada capítulo del largo), los dos pedidos de imágenes, el título y la descripción, el corte a cámara (con sus correcciones) y el de tomas. No: la investigación, las fuentes, la verificación, los controles ni los pedidos chicos (describir tomas, ubicar el círculo).
- **Panel:** «Guías» en el Estudio (`/guides`): por trabajo, con su marca y si está activa; crear, editar (una versión nueva solo si cambió el texto), pausar, borrar e historial con restaurar. «Guardar como guía» junto a «Le pediste…» de una edición abre una guía nueva con ese pedido.

## 15. Edición de video con material propio (ADR 0037)

El operador sube su material y explica qué quiere. La IA arma un primer corte que se abre en un **editor** (reproductor de Remotion en el navegador, misma composición que el render). Ahí se cambia a mano o pidiéndole a la IA. La voz se paga con «Generar voz» y el render con «Exportar». Vive aparte de los documentales: tablas, etapas y documentos propios. En el panel está en `/edits`, con el botón «Editar mi material» de `/videos` (el menú marca «Videos»).

- **Etapas** (`packages/core/src/edits`): `uploading → preparing → planning → editing ⇄ voicing`, `editing → rendering → in_review → approved` (y `archived`). Solo `transitionEdit` (`packages/db/src/queries/edits.ts`) escribe `edits.stage` (regla 2, con test). Pausa y falla van aparte, como en los videos.
  - `uploaded` exige al menos un video o una foto. `askAi` (desde el editor o la revisión) exige la nota del operador; queda en `edits.note` hasta que la IA la usa (el `jobDone` de `planning` la pasa al documento `plan` como `request`).
  - `makeVoice` («Generar voz») va a `voicing` y vuelve al editor. `export` va a `rendering`. Desde la revisión, `backToEditor`; desde `voicing` también, pero solo si la voz falló (sin créditos, sin Whisper): mientras se hace, `transitionEdit` lo rechaza.
  - `addMaterial` vuelve a `uploading` desde `preparing` (cuando ningún archivo sirvió), el editor o la revisión: lo nuevo se prepara y la IA corta otra vez.
  - Una corrección que cambia lo que se dice pide voz nueva (`needsNewVoice`); el resto solo pide exportar otra vez.
- **Tablas** (migraciones `0040` a `0043`, solo agregan o aflojan; la `0042` suma `generation_runs.edit_id` para que el consumo de IA de una edición sin marca tenga dueño, y la `0043`, `usage_events.edit_id` con `video_id` opcional, para los caracteres de la voz):
  - `edits`: nombre, pedido (`brief`), datos (`facts`, la única fuente de números; regla 9), formato (`9x16` o `16x9`), voz (`elevenlabs`, `uploaded` o `none`), marca opcional, etapa, condición, nota, aprobación y borrado de originales.
  - `edit_assets`: cada archivo con su nombre corto (`ref`: `v1`, `f1`, `m1`, `a1`, `logo1`; `nextAssetRef`), tipo, peso, lo que mide el worker al prepararlo (duración, medidas, copia, cuadros) y `problem` si no se pudo usar.
  - `edit_documents`: `transcript` y `catalog` (a cámara), `plan`, `check`, `voice`, `render`, `script` (el guion para grabar, ADR 0044) y `publish` (el paquete para publicar, ADR 0045), versionados como `video_documents`. `edits.script_request` (jsonb, nullable): el guion que se está escribiendo o por qué falló (migración `0050`).
- **Subida por partes** (`/edits/<id>/upload`, rutas y no Server Actions):
  - `POST /edits/<id>/upload` controla el archivo antes de recibir nada (`checkEditUpload`: tipo por zona, HEIC rechazada con aviso, un solo logo, música y voz, 500 MB por archivo y 2 GB por edición) y deja `uploads/<upload>.json`.
  - `PUT …/<upload>?offset=N` agrega una parte de 8 MB como mucho (`chunkAction`): repetida se ignora, con hueco se rechaza con 409, y la respuesta siempre dice cuántos bytes hay. El navegador manda un archivo a la vez y reintenta cada parte hasta 5 veces.
  - `POST …/<upload>` controla el tamaño, mueve el archivo a `original/<upload>.<ext>` y lo guarda en `edit_assets`.
  - Las rutas piden la sesión del operador y el mismo origen. Las partes de 8 MB entran en el tope del proxy de Next (42 MB).
- **`edit.prepare`** (`apps/video-worker/src/edits/prepare.ts`, una edición a la vez): mide cada archivo con `ffprobe` y, en una sola pasada de `ffmpeg`, deja dos copias de cada video (`prepareArgs`):
  - `prepared/<ref>.mp4` para el render: hasta 1920 px, CRF 22, cuadro clave cada 2 s;
  - `proxy/<ref>.mp4` para el editor: hasta 1280 px, CRF 28, cuadro clave cada medio segundo (salta rápido).
  
  Las dos con colores normales si venía en HDR (tone mapping de `clips.py`), H.264, 30 cuadros y sonido AAC. Las fotos van derechas (ffmpeg aplica el EXIF, también el 5.1 del servidor) y achicadas, y el audio en AAC. Los cuadros para la IA salen de la copia del editor (`framePlan`: cada medio segundo hasta 20 s, más espaciados después, 40 como mucho). Un archivo que no se puede usar queda con su `problem` y los demás siguen. Si no queda ningún video ni foto, la edición se frena sin reintento. Al terminar pasa a `planning`. El barrido del worker la reencola si quedó en `preparing` más de 15 minutos sin falla.
  - Medido (2026-12-09): las 6 tomas de la casa (183 MB, 1080p, dos en HDR) en 134 s en la PC de la fábrica; copias de 225 MB para el render y 62 MB para el editor. En el servidor, 15 s de 4K HDR tardan 86 s (~6× lo que duran) y 15 s de 1080p HDR, 54 s.
- **Archivos**: `media/edits/<id>/` con `original/`, `prepared/`, `proxy/`, `frames/` y `uploads/` (lo que queda de subidas a medias; lo borra `edit.prepare`). La ruta `/media/edits/…` los sirve **solo con la sesión del operador**, con `Range` y nunca los originales. «Descartar» borra la carpeta entera. Fuera del backup.
- **Videos a cámara** (segunda versión, C1; migración `0046`, agrega `edits.kind` y `edit_assets.recording` y amplía los valores de etapa y documento):
  - `edits.kind` (`takes` o `camera`) se elige al crear y no cambia. `nextEditStage` lo recibe porque las etapas difieren: a cámara es `preparing → transcribing → planning → editing` (`EDIT_JOB_NEXT.camera`; al terminar la transcripción, el worker encola el corte). La máquina de estados rechaza ahí `makeVoice` (la voz es la de la grabación; `voice_source` queda en `none`) y, hasta C4, `export`.
  - **La grabación** tiene su zona de subida (`recording`, un solo video) y queda marcada en `edit_assets.recording`; el resto son tomas de apoyo. Sin ella no se puede terminar de subir, y `edit.prepare` la rechaza si no tiene sonido.
  - **`edit.transcribe`** (`apps/video-worker/src/edits/transcribe.ts`): `transcribe` (ver «Escuchar una grabación», §14) sobre `prepared/<ref>.mp4`, la copia que después se corta, y guarda el documento `transcript` (`editTranscriptDocSchema`: tramos con sus palabras numeradas y de qué archivo salen). La misma grabación (por su id) se escucha una sola vez. Si nadie habla, se frena y se vuelve a subir.
  - **El corte por frases (C2; migración `0047`, que suma el documento `catalog`).** `edit.plan` de una edición a cámara va a `planCameraEdit` (`apps/video-worker/src/edits/camera.ts`); la lógica sin I/O está en `packages/video/src/camera/`. Dos pedidos a la IA (tarea `edit.plan`), como enseñó C0:
    - **Catálogo** (`CAMERA_CATALOG_RULES`): qué muestra cada momento de cada toma de apoyo (qué se ve, con qué palabras va, si está movida y dónde está lo importante). Se guarda solo, como documento `catalog` (`cameraCatalogSchema`), así cada toma se mira una vez: si se suma material, `mergeCatalog` agrega solo las nuevas y saca las borradas.
    - **Corte** (`cameraPlanRules`, `cameraPlanPrompt`): la IA recibe `transcripcion.txt` (palabras numeradas con su segundo), `pedido.txt`, `datos.txt`, `catalogo.json`, los cuadros de la grabación y, al rehacer, `plan-actual.json`. **Contesta con números de palabra, nunca con texto**: no puede poner palabras en boca de nadie. Pedazos (`pieces`) en el orden en que se dijo y dentro de un tramo; tomas encima (`covers`) sobre las palabras que ilustran, `same` (muestra eso) o `related` (el material o el resultado de eso, nunca otra acción del mismo proceso). `spelling` solo corrige tildes, mayúsculas y puntuación: si cambia las letras, `cameraPlanDoc` lo pasa a `doubts`.
    - **Control en código** (`checkCameraPlan`): pedazos en orden, sin repetir palabras y dentro de un tramo; 10–90 s; cada toma existe en el catálogo, va sobre palabras que quedaron, no se pisa con otra y se ve al menos 0,7 s. Se devuelve **una vez**; si después solo fallan tomas, se sacan (`withoutBadCovers`) y el corte queda; si falla lo que se dice, la edición se frena con «Reintentar».
    - **Tiempos** (`cut.ts`): `cutPieces` pone los pedazos uno tras otro en cuadros enteros (con aire antes y después según corten en una pausa o entre palabras); `cutCovers` estira una toma hasta la siguiente si volver a la persona duraría menos de un segundo. El reproductor y el render leen los mismos números (`cameraVideoProps`, composición `CameraVideo`, cortes secos hasta C4).
    - **El panel** (`components/edits/camera-cut.tsx`, `lib/camera-cut.ts`): `buildCameraCut` lee del servidor el corte, sus versiones, la transcripción, el catálogo, los archivos (sin fechas) y la marca; `cameraCutView` arma lo que se ve a partir de un corte, así el navegador lo recalcula con cada cambio. En la PC: reproductor, deshacer y rehacer, «Guardar» (Ctrl+S), lo que encuentra el control, «Subtítulos», «Versiones» y, al lado, **la transcripción editable** (C3). En el celular: el corte, lo que quedó con su toma, las dudas y «Pedirle a la IA». Exportar viene con C4c.
    - **Cambiarlo desde el texto (C3).** Como la IA, el operador solo elige palabras que se dijeron y en su orden: se guarda qué palabras quedan y `piecesFromKept` arma los pedazos (`packages/video/src/camera/edit.ts`). Se elige una palabra (con Shift, un tramo) y se saca o se recupera (`setWordsKept`; también la frase entera); una toma sobre palabras que salieron sale con ellas y el panel lo avisa. Una palabra se escribe de otra forma solo en los subtítulos (`spellWord`, en `spelling`; el sonido no cambia). La palabra fuerte (`strong`, como mucho una por frase, `strongWords`) la marca la IA y el operador la cambia (`toggleStrong`). Al reproducir, la palabra que se dice se marca en el texto.
    - **Guardar** (`saveCameraPlanAction`, `restoreCameraPlanAction`): Zod, misma grabación que la transcripción y `checkCameraPieces` (pedazos dentro de un tramo, en orden, sin repetir); con eso se guarda como versión «a mano» con `saveEditPlanByHand` (rechaza si mientras tanto se guardó otra). Lo demás de `checkCameraPlan` (dura menos de 10 s, una toma que casi no se ve) se muestra y no frena.
    - **Subtítulos (C3)**: `cameraCaptionWords` pone las palabras que quedaron, como se escriben, en los segundos del video; `captionGroups` (el mismo de E6) las agrupa de a 3, sin cruzar un corte, con la fuerte sola. Se ven de entrada (la voz es la de la grabación; `cameraCaptionsOf`) y el panel cambia si se ven, la altura y el tamaño (`captions`, como en E6). El componente `Captions` y la tipografía de la marca están en `render/edit-text.tsx`, compartidos con la composición por tomas; la palabra fuerte va más grande, en una caja del color de la marca.
    - **La imagen (C4a)** (`packages/video/src/camera/shots.ts`), con los valores de C0: en cada corte sobre la persona la cámara se aleja o se acerca (`CAMERA_FAR` 1,35 y `CAMERA_NEAR` 1,75, alternados), así no se nota el salto; en la palabra fuerte se acerca un poco más con un resorte, salvo que esté tapada por una toma o caiga en el primer 0,7 s del pedazo (`cameraShots`, `zoomAt`), y al volver de una toma entra con un empujón. Apunta a **la cara**, que el operador marca tocando el reproductor (`face`, en la grabación, de 0 a 1; sin marcar, arriba al centro: `DEFAULT_FACE`); `faceInFrame` y `faceInVideo` pasan de la grabación al cuadro y al revés, y `personMove` nunca deja ver un borde. Si la grabación no llena el cuadro, la cámara no se mueve. Cada toma entra según lo que había antes (`coverEntrances`): de costado después de la persona, con un zoom chico después de otra toma, con un destello después de un salto dentro de la misma, y sin nada si sigue donde estaba. **A mano, desde la transcripción**: con palabras elegidas, «Poner una toma» o «Cambiar la toma» abre el catálogo con un cuadro de cada momento (`setCover`, reemplaza las que había ahí) y «Sacar la toma» deja ver a la persona (`removeCovers`); en el texto, las palabras tapadas se marcan con el nombre de su toma.
    - **Los textos sobre el video (C4b)**, con los de C0: el texto grande del comienzo (`hook`, 2,4 s, palabra por palabra), un cartel por cada cosa que enumera (`signs`: la palabra donde aparece y el texto, «2. Las costuras», con el número en el color de la marca; 2,3 s o hasta el siguiente) y la placa final (`closing`: dos láminas, el logo y la frase; 2,7 s **después** de la charla, así que suma al video). Los escribe la IA en el mismo pedido del corte, sacados de lo que dice; null es «sin ese texto» y los cortes de antes no los tienen. **Ningún número que no se diga**: `checkCameraTexts` busca cada número de los textos (con cifras o en palabras; «una» en un texto es un artículo) entre las palabras que quedaron, y lo que falla vuelve en la vuelta de corrección y, si sigue, sale ese texto solo (`withoutBadParts`). Los textos del operador no se controlan: son suyos. El logo es el que se subió a la edición o, si no, el de la marca (`brandVideoStyle`). En el panel, «Textos sobre el video» cambia los tres; un cartel se pone eligiendo su palabra en la transcripción («Poner un cartel», con el número que le toca) y sale con su palabra (`addSign`, `setSignText`, `removeSign`, `setCameraText`; `tidyCameraTexts` al guardar).
    - **Los gráficos animados (C6, ADR 0037).** **Pasos (C6a)**: una lista arriba a la izquierda que entra con el primer paso nombrado y se tilda a medida que los nombra (`steps`: la palabra y una o dos palabras de texto; de 3 a 6, `CAMERA_STEPS_MIN`/`MAX`); el que se nombra va más grande y la lista se va 2 s después del último (`CAMERA_STEPS_HOLD_SECONDS`). La elige la IA en el mismo pedido del corte; `checkCameraTexts` controla, como lista entera (`steps: true` en el problema, así `withoutBadParts` saca la lista y deja el resto), que tenga de 3 a 6, que cada paso vaya sobre una palabra que quedó y en orden, sin números que no se dicen, y que **no se pise con los carteles**: si cuenta en voz alta van carteles, si nombra partes seguidas, pasos (si chocan, quedan los carteles). Como van en el mismo lugar, en el tiempo (`cameraTexts`) el texto del comienzo y un cartel anterior se van cuando entra la lista, y un cartel mientras está no se dibuja (los del operador no se controlan). Efectos: un barrido al entrar y un tilde (`tick`, el de C0) en cada paso. En el panel, «Pasos» en «Textos sobre el video» y «Poner un paso» en la transcripción (`addStep`, `setStepText`, `removeStep`; salen con su palabra en `setWordsKept`). **Comparación (C6b)**: dos tarjetas con foto que entran de cada lado, inclinadas, cada una en la palabra que nombra su cosa, y un «≠» que cae en la palabra que dice que son distintas (`compare`: `a`, `b` y `versus`). La IA da para cada tarjeta un momento del catálogo y el código guarda la foto resuelta (`cardPhoto`: el medio del momento, su toma y su encuadre; un momento que no está deja la tarjeta sin foto); en la composición una foto es la foto y una toma de video queda detenida en ese cuadro (`Freeze`). El grupo mide lo mismo en los dos formatos, centrado. `checkCameraTexts` la controla entera (`compare: true`): las dos cosas sobre palabras que quedaron y en orden, el «≠» después de las dos, sin números que no se dicen y sin pisarse con los pasos ni con los carteles (si chocan, quedan ellos). Se va 1,6 s después de su última palabra (`CAMERA_COMPARE_HOLD_SECONDS`). **Los gráficos comparten el lugar** (`cameraTexts`): el que está se va cuando entra el siguiente; el texto del comienzo y un cartel anterior se van cuando entra uno, y un cartel mientras hay uno no se dibuja. Efectos: un barrido por tarjeta, de su lado, y un golpe en el «≠». **Círculo (C6c)** (`packages/video/src/camera/mark.ts`): un círculo como hecho con marcador (un poco más de una vuelta, despareja) sobre algo que se ve en la toma de una palabra (`mark`: la palabra, qué se marca y `box`, su caja en la toma, de 0 a 1). Queda quieto sobre la toma, sin seguir nada (por eso la regla pide momentos `steady`), y se dibuja **dentro de la toma**, así crece con su zoom lento (`coverDrift`). La IA del corte elige la palabra y qué marcar, pero no ve las tomas: después del corte, `placeMark` (worker) manda **un pedido chico aparte** (`CAMERA_MARK_RULES`, esfuerzo bajo) con el cuadro guardado más cercano al segundo de la toma en esa palabra y pregunta dónde está (`markAnswerSchema`; `markBoxOf` descarta «no se ve» y cajas casi invisibles o enormes). Si no lo encuentra o el pedido falla, el círculo queda **sin lugar y no se dibuja** (mejor ninguno que uno mal puesto) y va una duda al operador; al rehacer el corte, la misma palabra sobre el mismo momento conserva su lugar sin preguntar. `markInFrame` pasa la caja de la toma al cuadro según cómo se encuadra (llena o entera, con su foco) y `pointInTake` + `undrift` hacen el camino inverso cuando el operador toca el reproductor. Controles: su palabra quedó y tiene toma encima (`mark: true`; si falla, sale solo el círculo). Sale con su palabra, y si su toma se cambia o se saca. Efecto: el marcador (`scratch`, el de C0). En el panel: «Círculo» en los textos («Marcar dónde va», que para el reproductor sobre la toma y se toca el centro de lo que se señala; el tamaño; sacarlo) y «Círculo acá» en la transcripción sobre una palabra con toma (`setMark`, `setMarkBox`, `removeMark`). En el panel, «Comparación» en los textos (qué dice cada tarjeta, vacío es solo la foto; su foto, elegida del catálogo o ninguna; el «≠»; sacarla) y en la transcripción «Comparar» con un tramo elegido (la primera palabra y la última, con la foto de la toma que las tapa, si hay) y «El ≠ acá» (`setCompare`, `setCardText`, `setCardPhoto`, `setVersus`, `removeCompare`; sale si se va la palabra de una de sus cosas).
    - **Las palabras gigantes detrás de la persona (C7, ADR 0037).** `big` en el plan: la palabra y de una a tres palabras tal cual se dicen, hasta 6 por video; el texto del comienzo va igual si `hookBehind` (los cortes de antes, no). `packages/video/src/camera/big.ts` tiene lo puro: tamaño, lugar sobre la cabeza, qué cuadros recortar y la cámara abierta mientras están (`openShots`). Al exportar, `edits/behind.ts` saca los cuadros de cada texto con ffmpeg, `matte.ts` recorta a la persona con MODNet (`onnxruntime-node`, CPU, ~1 s por cuadro en el servidor, con el candado de los renders) y deja una máscara PNG por cuadro en `edits/<id>/masks`, que se borra al terminar. La composición dibuja el video, la palabra y otra vez el video con la máscara. Sin modelo (`MATTE_MODEL_DIR`), sin aire sobre la cabeza o si el recorte falla, la palabra va adelante. En el panel siempre se ve adelante.
    - **Cuándo empieza una palabra (2026-12-30).** Whisper solo alinea los finales, así que una pausa corta quedaba dentro de la palabra siguiente. `startAfterPauses` (`transcript.ts`) corre el comienzo al final de esa pausa (0,18 s o más, `WORD_PAUSE_SECONDS`).
    - **El reproductor no muestra negro en los cortes.** Cada pedazo es un video aparte que tiene que cargar: se monta 1 s antes y el reproductor espera (`premountFor` y `pauseWhenBuffering` en `CameraVideo`). Debajo queda siempre la última imagen vista (`Held`), también al saltar a otro punto. La grabación se baja una sola vez a la memoria del navegador (`useInMemory`, hasta 200 MB), así un corte no vuelve a pedirla. Al exportar no cambia nada.
    - **Los gráficos que diseña la IA (D5, ADR 0053).** `graphics` en el plan: el encargo (palabras, lugar, tamaño y qué muestra) y `design`, una lista de formas validada con Zod, nunca código. `packages/video/src/camera/graphics.ts` tiene los schemas y el control (`checkGraphic`); `fitGraphics` (`props.ts`) mide el lugar libre antes de diseñar; `apps/video-worker/src/edits/camera-graphics.ts` lo pide a la IA (tarea `edit.plan`), lo dibuja en cuadros con la composición `graphic`, se lo muestra y lo corrige, con un tope de 15 minutos por corte. Lo dibuja `render/CameraGraphic.tsx`, igual en el panel y al exportar. Si no pasa, el momento queda sin gráfico.
    - **El panel que explica (ADR 0054).** `panel` en el plan: escenas (`kind`, desde y hasta qué palabra, y lo que aparece, cada cosa en su palabra) y capítulos; null o sin el campo, la persona llena el cuadro como siempre. Solo en 9:16 y con una cara a la vista. `packages/video/src/camera/panel.ts` tiene los schemas, los tiempos (`placePanel`: las escenas cercanas se unen, el panel nunca queda vacío), el lugar de la persona (`panelPlace`) y el control de lo que manda la IA (`checkPanel`). Lo dibuja `render/PanelScenes.tsx`. Mientras está, no se dibuja nada más (`clearUnderPanel`, `beforePanel`). La persona recortada se guarda por cuadro de la grabación en `edits/<id>/cutout/<asset>/` y se reutiliza (`cutOutForPanel`); el chequeo solo recorta los cuadros que mira. Sin recorte (el editor), la cabeza queda debajo del borde.
    - **Subir una imagen desde el editor (ADR 0054).** Un video a cámara en `editing` acepta archivos de la zona `media` (`takesFiles` en `packages/core`). Al terminar la subida se encola `edit.prepare` con `assetId`: prepara solo ese archivo, sin mover la etapa, y lo suma a `catalog` (`addToCatalog`) con lo que se pidió mostrar. El editor (`camera-asks.tsx`) vuelve a leer la página cada 3 segundos y, cuando está, lo pone en el panel (`showPicture`). `asks` en el plan son los pedidos de la IA.
    - **Mostrar lo que se dice (ADR 0054).** `demos` en el plan: `filters` (los colores van cambiando) y `light` (se apaga y se enciende), sobre las palabras que lo nombran. Es el mismo filtro de color, que cambia por cuadro (`colorOn`).
    - **El cierre sobre la persona (ADR 0054).** `closingOver` en el plan: la frase va en los últimos 2,6 s de la charla, sin sumar tiempo. Los cortes nuevos lo traen; los de antes siguen con su placa, y se cambia en Textos.
    - **La pantalla partida (C8, ADR 0037).** Cada toma del plan puede llevar `split`: en vertical va arriba (16:9 a todo el ancho) y la persona sigue abajo; en horizontal, mitad y mitad. `camera/split.ts` tiene las partes y el encuadre de la persona (la cara centrada, con la cámara más quieta). No va con el círculo (`mark`), que se marca sobre la toma entera, ni si la grabación no llena el cuadro.
    - **El estilo (C9, ADR 0037).** `style` en el plan: `lively` (el de siempre, y el de las ediciones sin el campo) o `sober`: la cámara va de 1 a 1,15 (`CAMERA_MOVES`), las tomas entran con corte seco y sin su efecto de sonido, los subtítulos van chicos y blancos, y el logo aparece 2 segundos al lado de la cara desde la palabra `logoAt` (`camera/style.ts`). `logoAt` lo propone la IA en todos los cortes; el estilo lo elige el operador y se conserva cuando la IA rehace el corte.
    - **Varias grabaciones (C10, ADR 0037).** Hasta 4 (`EDIT_RECORDINGS_MAX`), en el orden en que se subieron. Whisper escucha cada una una sola vez y `camera/recordings.ts` junta las transcripciones en una sola línea de tiempo, con las palabras numeradas de corrido y `parts` (dónde empieza cada una): el corte, los subtítulos, las tomas y los textos no cambian. Al dibujar, cada pedazo sale de su grabación (`people[piece.person]`), con su cara (`face` la de la primera, `faces` las otras) y su voz limpia (`sound/voice-2.wav`). Un corte sigue sirviendo si se agrega una grabación al final (`sameRecordings`); si se saca o cambia el orden, la IA lo arma de nuevo. Con una sola, los documentos son iguales a los de antes.
    - **El sonido (C4c)**, con el de C0: la voz es la de la grabación; encima, la música, los efectos y el sonido propio de las tomas, bajito (`CAMERA_TAKES_VOLUME`, con una entrada y una salida suaves; la copia desenfocada de una toma no suena). **La música** es un hip hop de 88 BPM hecho por código (`camera/sound.ts`, `makeMusic`): solo acordes hasta que el ritmo entra en una palabra, un silencio sobre las palabras de una pregunta o un remate (vuelve con el pedazo siguiente) y, con placa final, el ritmo se corta cuando aterriza el logo y queda un acorde. La palabra del ritmo y el silencio los elige la IA en el pedido del corte (`music`) y el operador los cambia desde la transcripción («Que entre el ritmo acá», «Silencio acá»; `setBeat`, `setSilence`); sin elegir, el ritmo entra al empezar el segundo pedazo (`cameraBeatWord`). Si se subió música, suena esa en vez de la del código. **Los efectos** (`makeEffects`): golpe al empezar y al entrar el ritmo, barrido en cada toma que entra (más fuerte de costado) y en cada cartel, golpe en un destello, «pop» en las palabras fuertes y barrido, golpe y acorde en la placa. `cameraSoundMake` arma, a partir del corte ya puesto en el tiempo, qué hace el código (`sound.make`, datos puros): **el panel lo convierte en WAV en el navegador** (`use-camera-sound.ts`, URLs `blob:`; la primera vez tarda un segundo, las siguientes 0,2 s, y espera medio segundo a que el corte deje de cambiar) y el worker lo escribe en archivos antes del render, así suena igual en los dos (`withCameraSound`). **La música baja cuando se habla** (`musicDuck`: 0,3 mientras se dice una palabra, sube en las pausas), calculado con los tiempos de las palabras y no escuchando la voz como hacía C0 con ffmpeg. En el panel, «Sonido»: música sí o no y su volumen, la palabra del ritmo y el silencio, efectos sí o no, sonido de las tomas sí o no (`sound`, opcional: los cortes de antes usan `DEFAULT_CAMERA_SOUND`).
    - **Exportar (C4c)**: «Exportar» funciona igual que en E7 (la máquina de estados ya no lo rechaza en un video a cámara; solo «Generar la voz»). La acción de la web controla la charla con `cameraExportProblems` (los pedazos y la duración; una toma que casi no se ve no frena) y encola `edit.render`; el worker lo reparte por tipo y el de cámara es `apps/video-worker/src/edits/camera-render.ts`: limpia la voz de la grabación con la cadena de C0 (`cameraVoiceArgs`: sin retumbe, menos «caja», presencia, compresor, sin eses duras, −15 LUFS) en `sound/voice.wav`, que reemplaza el sonido de la grabación en cada pedazo (`person.voice`); escribe la música y los efectos que el código hace para ese corte (`sound/music.wav`, `sound/effects.wav`, los mismos números que el panel); copia el logo de la marca a `brand/`; renderiza la composición `camera` (`EditRenderJob.composition`), deja el audio en −14 LUFS y controla el MP4 con `checkEditRender`. Revisar, aprobar, descargar y borrar los originales son los de E7. `cameraVideoFrames` vive en `camera/props.ts`: el worker no puede importar la composición (carga el CSS de las tipografías).
    - Sin segunda escucha del corte por ahora (decidido el 2026-12-15): las palabras mal oídas se corrigen a mano.
    - Medido (2026-12-15, grabación de Parce de 143 s y 5 tomas, en la fábrica): preparar 104 s, transcribir 287 s, catálogo 142 s (123 cuadros, 40 momentos), corte 154 s; USD 0,50 de lista de la suscripción. Quedaron 37,1 s, sin vuelta de corrección.
- **El plan** (`packages/video/src/edits`): `editPlanSchema` (escenas con toma, desde qué segundo, duración, relato, título, datos en pantalla y sonido original; placa final, música, lo que falta, lo descartado y preguntas). `checkEditPlan` controla en código que cada tramo esté dentro de su toma, que el video dure 10–90 s, que el relato entre en su escena (3,5 palabras por segundo como máximo), que coincida con la voz elegida y que ningún número, ni en cifras ni en letras, salga de otro lado que el pedido y los datos. Con placa final, la última escena no puede tener textos en pantalla: la placa va encima y los tapa (lo encontró E8: el horario que pidió el cliente quedaba oculto). Una lista de textos vacía (`texts: []`, que la IA a veces manda) cuenta como ninguna: valen su `title` y sus `chips` (`sceneTextsFor`, `sceneScreenTexts`); al guardar a mano, el editor los deja vacíos. Que la imagen acompañe lo que se dice lo controla la IA (`editCheckAnswerSchema`): marca dudas y no corrige.
- **`edit.plan`** (`apps/video-worker/src/edits/plan.ts`): lo encola `edit.prepare` al terminar, «Pedirle a la IA» (`askAiAction`) y el barrido (si quedó en `planning` más de 15 minutos). Comparte el candado de IA con las oficinas.
  - **El corte** (tarea `edit.plan`): la IA recibe `CLAUDE.md` (`editPlanRules`: formato, voz, música, logo), `pedido.txt`, `datos.txt`, `material.json` (`editMaterialJson`), `marca.md` si la edición tiene marca y, al rehacer, `plan-actual.json` con el pedido del operador o el aviso de material nuevo (`editPlanPrompt`). Mira hasta 160 cuadros (`pickPlanFrames`: con más, cada toma conserva una parte pareja). Si `checkEditPlan` encuentra problemas, se lo devuelve **una vez** (`editPlanCorrection`); si siguen, la edición se frena con «Reintentar» y los problemas.
  - **El control** (tarea `edit.check`): los cuadros del tramo exacto de cada escena (`checkFrameTimes`, 3 a 8), recortados como los ve el público (`checkFrameArgs`, `editFraming`) desde la copia del editor, contra el relato, el título, los datos y la placa (`editCheckPlanJson`: sin el porqué del editor). Marca dudas, no corrige. Si no corre, el plan se guarda igual y el panel avisa que esa versión no se controló.
  - Plan y control se guardan juntos con `completeEditJob` (el control con la versión del plan que miró) y la edición pasa a `editing`. Cada intento queda en `generation_runs` con su `edit_id`; los rechazados por el código, con `check_problems`.
  - Medido (2026-12-09, la casa, Sonnet): 94 s en total; corte 23k/5k tokens (USD 0,15 de lista), control 8k/2k (USD 0,05), de la suscripción.
- **El editor** (`/edits/<id>` en `editing`; `components/edits/edit-cut.tsx`): `@remotion/player` dibuja el corte en el navegador con la composición `edit` (`packages/video/src/render/EditVideo.tsx`, exportada como `@radev/video/render/edit`), la misma que va a renderizar el worker. Usa las copias del editor (`buildEditCut`, `apps/web/lib/edit-cut.ts`); el render usará las de 1920 px.
  - **La pantalla**: `EditCut` tiene el plan, lo seleccionado y las acciones, y los pasa como `Editor` (`editor-model.ts`). En la PC (desde 1024 px) los usa `EditWorkspace`, a pantalla completa: herramientas (`edit-panels.tsx`), reproductor, `EditInspector` y `EditTimeline`; en el celular, una lista de escenas. Las ondas de la voz y la música las calcula el navegador (`waveform.tsx`).
  - **Lo que el editor agrega al plan** (E4, todo opcional: los planes de la IA siguen sirviendo): `id` fijo de cada escena, `speed` (0,5× a 2×; la escena usa `seconds × speed` de la toma, `sceneSpan`), `position` (por dónde se recorta), `framing` (automático, llenar o entera), `motion` (suave, acercar, alejar, quieta) y `texts` (texto, estilo Título/Dato/Cartel, centro en x e y de 0 a 1, cuándo entra y cuándo sale). Si una escena tiene `texts`, reemplazan a `title` y `chips` de la IA; `normalizeEditPlan` convierte unos en otros y da los `id` que faltan por el lugar (un plan viejo da siempre los mismos).
  - **Las operaciones** son funciones puras de `packages/video/src/edits/editor.ts`, con tests: `moveScene`, `duplicateScene`, `deleteScene`, `splitScene` (el relato queda en la primera parte; cada texto va con la parte donde aparece), `trimScene` (el comienzo corre el tramo dentro de la toma, el final lo alarga sin pasarla), `slideScene` (corre el tramo sin cambiar lo que dura) y `setSceneSpeed` (mantiene el tramo).
  - **Pantalla** (solo en la PC; en el celular, el corte con la lista de escenas, «Pedirle a la IA» y las versiones): el reproductor con un cuadrado para arrastrar el texto elegido; la línea de tiempo (`edit-timeline.tsx`: bloques del ancho de lo que duran, arrastrar para ordenar, bordes para recortar, fila de textos, cursor que sigue al reproductor); el panel de la escena (`edit-inspector.tsx`); la placa final; las dudas del control, que siguen a su escena por `id` aunque cambie de lugar (`readDoubts` lee la versión del plan que miró el control); deshacer y rehacer en memoria (`use-history.ts`, Ctrl+Z y Ctrl+Shift+Z; escribir en un campo o arrastrar es un solo paso).
  - **Guardar** (botón y Ctrl+S): `saveEditPlanAction` valida con Zod, normaliza y guarda una versión nueva con `origin: "operator"` (`saveEditPlanByHand`), solo en `editing` y solo sobre la versión que se estaba editando: si la IA u otra pestaña guardó otra, no guarda y lo dice. Lo que encuentra `checkEditPlan` (un número que no está en los datos, un video de menos de 10 s) se ve en vivo y no frena el guardado; va a frenar «Exportar» (E7). «Volver a esta versión» (`restoreEditPlanAction`) guarda una versión vieja como la más nueva. Con cambios sin guardar, avisa al cerrar la pestaña y «Pedirle a la IA» espera.
  - **La marca** (`brandStyle`): el color de acento pinta los carteles y el botón de la placa final, con texto blanco o negro según se lea mejor (`readableOn`); la tipografía de títulos (`fonts.display`, nunca más fina que 700 sobre video) va en todos los textos y la placa; y si la edición no subió logo, la placa usa el de la marca (`logoAsset` del tema o su primer logo, como URL `/media/...`). Sin marca: amarillo y Hanken Grotesk. Las 10 tipografías de las slides vienen en `packages/video/src/render/edit-fonts.ts` (el navegador baja solo la que usa); en el render, la composición espera a que cargue (`useDelayRender`), en el reproductor no.
  - **Color, transiciones y audio** (E5, `packages/video/src/edits/look.ts`, campos opcionales):
    - `filter` por escena: un preset (natural, cálido, frío, vívido, blanco y negro, cine) más brillo, contraste y saturación. Es un filtro CSS sobre la toma (`filterCss`) más una capa de color en `soft-light` y, en cine, una viñeta; los textos no se tiñen. «Aplicar a todas las escenas» copia el de una.
    - `transition` por escena (cómo entra): corte, destello (el de siempre y el valor por defecto, así los cortes de la IA no cambian), fundido, deslizar o zoom, en medio segundo. **No cambia ninguna duración**: la escena anterior sigue medio segundo debajo (`sceneTails`) mientras entra la nueva, muda; si a la toma no le queda material, se congela su último cuadro (`Freeze`). La primera escena entra con corte.
    - `volume` por escena (el sonido original, 0,7 si no se eligió) y `audio.duck` en el plan: la música baja al 35 % mientras habla la voz, con una rampa de un tercio de segundo (`duckFactor`). Con la voz hecha, los tramos salen de los tiempos de sus palabras, juntando pausas de menos de 0,7 s (`voiceWindows`); sin ella, de las escenas con relato (`speechWindows`).
  - **Voz y subtítulos** (E6, `packages/video/src/edits/voice.ts`, documento `voice`):
    - «Generar voz» (`makeVoiceAction`, pide haber guardado) encola `edit.voice` (`apps/video-worker/src/edits/voice.ts`; sin reintento solo: podría pagar dos veces, queda la falla con «Reintentar» y «Volver al editor»). Con la voz de ElevenLabs (la de la edición o la comercial por defecto), todo el relato va en **un** pedido y se corta por escena con `splitScenes`: una parte por escena que habla, `voice/<toma>/pNN.wav` a −14 LUFS, con sus palabras. Cada toma va en una carpeta nueva, así el navegador nunca suena una vieja guardada en caché.
    - Lo pagado se guarda en `voice/take.json` antes que nada: el mismo texto, voz, modelo y velocidad (`voiceFingerprint`) reutiliza esa toma o la del documento vigente sin pagar. Los caracteres van a `usage_events` con `edit_id` (cuentan en el mes, como los de los videos).
    - **Las escenas donde no entra su relato se alargan solas** (aprobado por el operador el 2026-12-09, `fitScenesToVoice`): hasta la última palabra más 0,4 s; si a la toma no le queda material, empieza antes. Las más largas que su relato no cambian. Si algo cambió, se guarda una versión nueva del plan junto con la voz.
    - Con el audio del cliente, «Preparar la voz» (gratis) lo escucha con Whisper (`listen`, solo en la imagen de Docker) y deja una sola parte que suena desde el comienzo del video. Antes de eso ya suena en el reproductor (sin subtítulos).
    - En la composición (`editVoiceTrack`), cada parte suena desde el comienzo de su escena; si dura más, sigue sobre las escenas que no hablan y se corta donde empieza el relato siguiente. La voz vale mientras el relato y su orden sean los mismos (`voiceMatchesPlan`): cambiar un relato la apaga y el editor pide generarla de nuevo. `audio.voice` es su volumen.
    - **Subtítulos** palabra por palabra (`captionGroups`, como la prueba de la casa): grupos de hasta 3 palabras cortados en la puntuación y entre escenas, blancos con sombra, con la tipografía de la marca, y la palabra que se dice en su color de acento. `captions` en el plan: se ven (sí, si hay voz), altura y tamaño. No se ven sobre la placa final (taparían el botón).
    - `checkEditVoice` (falta la voz, cambió el relato, una escena donde no entra, el audio del cliente más largo que el video) se muestra junto con `checkEditPlan` y va a frenar «Exportar» (E7).
    - Medido (2026-12-09, la casa, «Carlos Pro»): 206 caracteres, 7 s; se alargaron 2 de las 6 escenas con relato (3 → 3,2 s y 3 → 3,4 s).
  - **Exportar, revisar y descargar** (E7, `packages/video/src/edits/render.ts` y `props.ts`, documento `render`):
    - «Exportar» (`exportEditAction`, pide haber guardado y nada pendiente en `checkEditPlan` ni `checkEditVoice`, también controlado en el servidor) pasa a `rendering` y encola `edit.render` (`apps/video-worker/src/edits/render.ts`; un reintento, 3 h de plazo). El trabajo vuelve a controlar el plan y la voz y que estén las copias.
    - La composición es la misma del reproductor y sus props salen de la misma función (`editVideoProps`): el editor usa las copias de 1280 px y el render las de 1920 px. El logo de la marca se copia a `brand/logo.<ext>` de la edición; sin música subida suena la hecha por código (`musicBed`, la de la prueba de la casa, `music/bed.wav`, que también se escribe al terminar la preparación para que el editor suene igual). La música entra y sale con un fundido.
    - Remotion enlaza la carpeta de la edición en el bundle (`symlinkPublicDir`), no la copia (los originales pesan hasta 2 GB), y el bundle se borra al terminar. **Un render a la vez** en el servidor: los documentales y las ediciones comparten un candado en el proceso (`renderLock` en `start.ts`).
    - Después, ffmpeg deja el sonido a −14 LUFS sin tocar la imagen (`editLoudnessArgs`) en `render/video.mp4`, y `checkEditRender` controla la duración (±0,25 s), el tamaño y que no esté vacío. El tiempo de render va a `usage_events` (`render`, con `edit_id`). Si falla sin arreglo (falta una copia), «Volver al editor».
    - Revisión (`in_review`): el video en la página, «Aprobar», «Volver al editor» y «Pedirle a la IA». Aprobado: «Descargar el video» (`/edits/<id>/download`, solo aprobadas, con el nombre de la edición) y «Volver a revisar» mientras haya originales, con la fecha en que se borran.
    - **Borrado de originales** (`cleanApprovedEdits`, en el barrido del worker): 7 días después de aprobar se marca `originals_deleted_at` (antes de borrar: desde ahí no se puede reabrir) y se borra toda la carpeta de la edición menos `render/`. La página deja de mostrar el material.
    - Medido (2026-12-09, la casa, PC de la fábrica): 23,3 s de video, 696 cuadros, 4 min 5 s de render; 16 MB; −14,0 LUFS.
  - **Privacidad en producción**: Caddy no sirve nada de `edits/` en el dominio público de imágenes (`infra/caddy/Caddyfile`, `@edits` en un `handle` antes del de imágenes: Caddy corre los `handle` antes que `respond`). El material de una edición solo sale por la web, con sesión.
  - El control de la IA mira los cuadros como los dejó el editor: con la velocidad (`checkFrameTimes`), el recorte movido (`checkFrameArgs`) y el encuadre elegido (`sceneFraming`). Al rehacer el corte, la IA recibe los cambios a mano en `plan-actual.json` y la regla de copiarlos en las escenas que no cambian.
- **Límites**: 500 MB por archivo, 2 GB por edición; los originales se borran 7 días después de aprobar y el video final queda. Con menos de 15 GB libres en el disco de `media/`, `/edits` y sus páginas recomiendan borrar media vieja o sin uso, sin borrar nada solo.

### 15.1 El color del material (ADR 0043, K1)
- **Dónde:** `color` en el plan (a cámara, `cameraPlanDocSchema`; de tomas, `editPlanDocSchema`), opcional: sin elegir, como se filmó. Lo elige el operador; un corte nuevo de la IA lo conserva y la IA no lo ve (`plan-actual.json` lo saca).
- **Cómo:** `packages/video/src/color.ts` arma con los cuatro controles (temperatura, intensidad, contraste y brillo, de −100 a +100) **una sola matriz** de `feColorMatrix` (en ese orden; `applyColorMatrix` la prueba en los tests). Las props llevan `color` (null si es Natural) y `render/color.tsx` define el filtro una vez (`FootageColor`) y lo pone en el estilo de cada foto y toma del material (`useFootageStyle`: en `Framed` y las fotos de las tarjetas a cámara, en `Footage` de tomas), antes del desenfoque del fondo. Los textos, gráficos, el círculo y el logo no lo usan.
- **Por color y blancos (K2):** `greens`, `blues`, `reds` y `whites` (con valor por defecto 0: un color guardado antes de K2 sigue valiendo). `colorFilterSteps` arma la lista de primitivas del filtro: la matriz de K1 y, por cada color movido, su versión cambiada, una máscara en el alfa (`c − ½·otros`, por 4; los blancos, el brillo de 0,7 a 0,95), `feComposite in` y `feMerge` sobre lo anterior. `applyColorSteps` corre la misma lista píxel por píxel en los tests (el pasto se pone más verde y la piel no cambia).
- **Panel:** «Color» en el editor a cámara y en la herramienta «Color» del de tomas (`color-panel.tsx`): estilos listos, los cuatro controles, «Por color» (verdes, azules, rojos y naranjas, blancos) y «Ver sin color», que solo cambia el reproductor.
- **El de la marca (K3):** `brands.footage_color`. El primer corte de una edición con marca arranca con ese color (`firstColor` en el worker, validado con `colorSchema`; uno inválido o Natural no se pone); los cortes siguientes conservan el de la edición. Se elige en una edición, viendo el video: «Guardar como el de la marca» (`saveBrandColorAction`), y «Usar el de la marca» lo trae a la edición. En Marcas → Identidad se ve cuál es y se puede sacar (`clearFootageColorAction`).
### 15.2 El guion para grabar (ADR 0044, G1)
- **Dónde:** en una edición a cámara, mientras está en «Subí el material» (`uploading`). Sección «Guion para grabar» (`components/edits/recording-script.tsx`), opcional.
- **Pedido:** el operador elige el largo (30, 45, 60 o 90 s) y una nota; `writeScriptAction` (`edits/script-actions.ts`) anota `edits.script_request` (`writing`, con `at`) con `requestEditScript` (una a la vez, solo a cámara y antes de subir la grabación) y encola `edit.script` con `{ editId, at }` (clave única por pedido). Si la cola no responde, el pedido queda fallado al toque.
- **Trabajo** (`apps/video-worker/src/edits/script.ts`, tarea de IA `edit.script`, Claude por defecto): solo si el pedido sigue siendo ese (`at`). Archivos: `CLAUDE.md` (`recordingScriptRules`), `pedido.txt`, `datos.txt`, `marca.md` (la voz de la marca) y, si se pide un cambio, `guion-actual.txt`; más las guías activas de «Guion para grabar» (`recording`). Respuesta: `parts` (un `hook`, de 1 a 5 `point`, un `close`).
- **Controles** (`packages/video/src/camera/script.ts`): `checkRecordingScript` (gancho primero, cierre al final, puntos, sin saludo, y ninguna cifra que no esté en el pedido o los datos: con dígitos o con letras desde diez, regla 9) frena; `scriptLengthProblem` (±25 % de 2,5 palabras por segundo) se le pide corregir pero no frena. Una corrección; si sigue mal, el pedido queda fallado con el motivo. `finishEditScript` guarda la versión y limpia el pedido en una transacción.
- **Panel:** cada parte en su caja, cuánto dura dicho, los avisos de los controles en vivo, «Guardar» (versión nueva, `saveEditScriptByHand`, con control de versión), «Ver otra versión», «Pedir el cambio» / «Escribir otro» y «Cerrar» un error.
- **Teleprompter (G2):** «Leer mientras grabo» abre `components/edits/teleprompter.tsx` encima del panel (pantalla completa donde el navegador deja), con el texto que está en el editor aunque no esté guardado. Sube solo: a ×1,0 tarda lo que se tarda en decirlo (`lib/teleprompter.ts`, de ×0,6 a ×1,6), con cuenta 3-2-1, línea de lectura a un tercio, un toque pausa, el dedo lo lleva para atrás, cuatro tamaños de letra y espejo. La pantalla no se apaga mientras está abierto (Wake Lock; si el navegador no puede, lo avisa). Velocidad, tamaño y espejo se recuerdan en el dispositivo (`localStorage`); no toca la base.
- **El corte lo usa (G3):** si la edición tiene guion, `planCameraEdit` le pasa a la IA `guion.txt` (la duración pensada y el texto por partes) y `cameraPlanRules({ hasScript })` suma «El guion»: es lo que pensaba decir y manda la grabación; de una frase repetida, la más fiel y de corrido; no cortar una idea a la mitad; lo improvisado queda si aporta; nunca agregar palabras; la duración apunta a la del guion. Sin guion, el corte es el de siempre. En el panel, «Tu pedido y tus datos» muestra «El guion que tenías» una vez subida la grabación.

### 15.3 El paquete para publicar (ADR 0045)

Con la edición aprobada, «Para publicar» pide el texto o la portada (`requestEditPublish`, uno por vez, en `edits.publish_request`) y encola `edit.publish` con su `at`: un trabajo de un pedido viejo no hace nada. En el worker, `edits/publish.ts` escribe el texto con la IA desde lo que quedó en el corte (`cameraSpoken` / `takesSpoken`) y lo controla (`checkPublishText`), o dibuja la portada: la composición `cover` monta el mismo video sin nada escrito (`cleanCameraProps` / `cleanEditProps`) en el cuadro elegido, con el título (`coverTitleLayout`), y espera su turno con los renders. La portada queda en `render/`, la carpeta que no se borra. `/edits/<id>/kit` arma el ZIP por streaming.

### 15.4 El cierre fijo de la marca (ADR 0046, T1)

`brands.video_closing` (migración `0052`), cargado en Identidad: la frase de la placa final de los videos a cámara nuevos. La pone el código (`withBrandClosing`, después de los controles): el plan guarda `closing` (la que se ve), `brandClosing` (la de la marca al hacer el primer corte) y `aiClosing` (la que propuso la IA). Un corte rehecho mantiene la del video, y en `plan-actual.json` la IA ve la suya, no la de la marca. En el panel, debajo de «Placa final», un botón pasa de una a otra.

### 15.5 Tipografías combinadas (ADR 0047)

`packages/video/src/camera/type.ts` tiene las seis combinaciones, parte la frase en título y resto (`splitText`) y calcula renglones y tamaños (`typeBlock`), sin I/O: el panel, el render y el recorte de la persona (`placeBehind`) usan la misma cuenta. El plan guarda `type`; sin él, la tipografía de la marca. El primer corte toma `brands.video_type` (migración `0053`) o `impact`; los siguientes conservan el del video. Las dibuja `render/type-text.tsx`, y `FontGate` espera a que carguen.

Cómo entran los textos (ADR 0048) lo guarda `motion` en el plan; sin él, `jump`. Los tiempos están en `camera/motion.ts` y el dibujo en `render/motion-text.tsx` (`MovingLine` y `Marked`).

El estilo «Con energía» (ADR 0049) suma `accents` a los datos del video: qué efecto va en qué cuadro, calculado en `camera/accents.ts`. `Camera` los aplica con `accentMove` y `LightLeak` dibuja la luz; el mismo cálculo pone el sonido de cada uno.

Los efectos de sonido (ADR 0050) salen de `cameraSoundMake`, que dice cuál va en qué segundo, y `makeEffects` los fabrica con el juego elegido (`plan.sound.kit`): el navegador para el panel y el worker para el video, con los mismos números.
