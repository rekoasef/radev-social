# Roadmap

Regla: **cada fase termina en algo usable** y tiene un criterio de "terminado" verificable. No se empieza una fase sin cumplir el criterio de la anterior. Sin fechas: al terminar la Fase 0 se usa su duración real como referencia para estimar el resto.

Fases 0 a 3: **100% local** (WSL + Docker Desktop). Servidor recién en la Fase 4. Costo: USD 0.

---

## Fase 0 — Cimientos (local)

- [x] Monorepo con pnpm workspaces + Turborepo (`apps/web`, `apps/worker`, `packages/core`, `packages/db`, `packages/slides`, `packages/ai`, `packages/publishers`)
- [x] TypeScript strict compartido, Biome, Vitest
- [x] Next.js App Router + Tailwind + shadcn/ui en `apps/web`
- [x] Docker Compose local: `postgres`, `web`, `worker` (esqueleto), con imágenes multi-arquitectura
- [x] Drizzle: tablas `brands`, `settings`; seed inicial de RAdev y Lumus desde `seeds/brands/` (sin assets todavía)
- [x] Better Auth con GitHub + lista blanca `ALLOWED_EMAILS`
- [x] Layout base del panel (navegación, selector de marca)
- [x] Sección "Comandos" del CLAUDE.md actualizada

**Terminado cuando:** levanto todo con un comando en WSL, entro con mi cuenta de GitHub, cualquier otra cuenta es rechazada, y veo RAdev y Lumus en el selector.

---

## Fase 1 — Design system, presets y gestión de marcas

- [x] Schemas Zod de `Slide` y `Carousel`, límites de caracteres y parser de énfasis
- [x] Tipografías curadas auto-hospedadas
- [x] Preset `bold` y preset `soft`, cada uno con su schema Zod de tokens
- [x] `SlideFrame` en formato `4x5` (único, ADR 0011), zonas seguras con la interfaz de TikTok, indicador de página
- [x] Plantillas v1: `cover`, `statement`, `question`, `cardGrid`, `flow`, `hubDiagram`, `comparison`, `costBreakdown`, `steps`, `bigNumber`, `chart`, `cta`
- [x] CRUD de marcas: crear, editar, archivar, borrar (solo sin posts)
- [x] Editor de identidad visual: elegir preset, formulario de tokens generado desde el schema, vista previa en vivo con slides de ejemplo
- [x] Tabla `brand_assets` y subida de assets (validación de tipo y tamaño); seed con los assets de Lumus
- [x] Página de preview de todos los tipos de slide por marca
- [x] Confirmar las zonas seguras superponiendo un render real sobre la captura de TikTok
- [x] Calibrar límites de caracteres con casos extremos
- [x] Tests de schemas de contenido y de tokens

**Terminada el 2026-09-24.**

**Terminado cuando:** la app reproduce fielmente las cuatro referencias de RAdev (con las reglas unificadas del preset), apruebo las slides sin referencia y un carrusel de ejemplo de Lumus, y puedo crear una tercera marca de prueba desde el panel, cambiarle colores, tipografías y logo, y ver el resultado sin tocar código.

---

## Fase 2 — Editor, render y exportación

- [x] Tablas `posts` (con `public_code`), `post_versions`, `assets`, `content_pillars`
- [x] Máquina de estados en `packages/core` con tests de invariantes
- [x] Listado de posts por marca con filtros por estado
- [x] Editor de carrusel: formulario por tipo de slide, reordenar, vista previa en vivo
- [x] Versionado: ver y restaurar versiones
- [x] Ruta interna `/render/[versionId]/[index]` con token y señal `__renderReady`
- [x] Worker con pg-boss y job `carousel.render` (Playwright, 4:5)
- [x] QA de render (desborde, zona segura, fuentes y assets)
- [x] Exportar: ZIP con PNGs 4:5 + copy, y copiar el copy con un toque
- [x] Adaptador `manual`: marcar como publicado
- [x] Ajustes a mano por arrastre (título, contenido, elemento gráfico) con guías y límites (ADR 0013)

**Terminado cuando:** armo un carrusel en la app, lo descargo y lo publico a mano en TikTok. Desde acá el sistema ya ahorra trabajo real.

> Cerrada el 2026-09-24 con todo lo de arriba hecho, pero **sin la publicación real**: queda pendiente para el primer post de verdad (ver `PROGRESS.md`).

---

## Fase 3 — Generación con IA

- [x] `packages/ai`: interfaz `AIProvider`, errores tipados (`validation`, `rate_limited`, `provider_error`)
- [x] Proveedor `claude-code`: Claude Code CLI en la imagen del worker, `CLAUDE_CODE_OAUTH_TOKEN` (generado con `claude setup-token`), workspace temporal fuera del repo con el CLAUDE.md armado desde la base
- [x] Proveedor `openrouter` con modelos gratuitos configurables
- [x] Tabla `ai_routes` + pantalla de ruteo por tarea con respaldo
- [x] Manejo de `rate_limited`: respaldo o reprogramación con backoff, y aviso (en el panel; el aviso por Telegram es de la Fase 4)
- [x] Tabla `generation_runs`; topes diarios y mensuales por marca
- [x] Tabla `brand_documents` y editor de voz, precios, casos y reglas con historial; seed desde `seeds/brands/`
- [x] Pilares con porcentajes (CRUD) y WhatsApp de la marca
- [x] Banco de ideas: carga rápida (mobile), listado, descarte
- [x] Jobs `ideas.generate` (modelo gratuito) e `ideas.research` (Claude con búsqueda web)
- [x] ~~Series recurrentes, empezando por "¿Cuánto cuesta realmente...?"~~ (quitadas en la Fase 6, ADR 0020)
- [x] Job `carousel.generate` → versión nueva → `carousel.render`
- [x] Rechazo con feedback y regeneración; regeneración automática por QA (máx. 2)
- [ ] ~~Importación del historial de posts → `winners.json`~~ → pospuesta a la Fase 6 (no hay historial con métricas)
- [x] Job `data.refresh` (Bluelytics) → `data.json` para Lumus
- [ ] Documentos de marca completos: `pricing.md` y `cases.md` de RAdev (lo completa el operador desde Marcas → Documentos; no bloquea: sin rangos la IA no muestra precios)

**Paralelo (no depende del código):** crear la cuenta de TikTok de Lumus; registrar la app de desarrollador de TikTok; definir el número de WhatsApp de RAdev; crear el bot de Telegram.

**Terminado cuando:** toco "generar" y en unos minutos tengo un borrador renderizado que aprobaría con cambios mínimos, para ambas marcas, y veo en el panel qué proveedor y modelo lo generó.

---

## Fase 4 — Producción y piloto automático

- [x] Servidor de producción: Oracle Always Free → si no hay capacidad, máquina propia con Cloudflare Tunnel → si no, VPS ≤ USD 5
- [x] Hardening: usuario no-root, SSH con llave, firewall 22/80/443, actualizaciones automáticas
- [x] DNS: `app.gestorlumus.site` y `media.gestorlumus.site` sin afectar Lumus
- [x] Docker Compose de producción con Caddy (HTTPS, bloqueo de `/render/*`) y volumen de media
- [x] Backup diario de Postgres y assets a R2 o B2 (capa gratuita) + prueba de restauración
- [x] Tabla `schedule_slots` y configuración por marca (arrancar con 1 post/día en la franja 14–21 h)
- [x] Calendario: arrastrar posts entre slots; programar, des-programar y re-programar
- [x] Ventana de generación (por defecto 02:00–07:00) y job `slots.fill` respetando la mezcla de pilares
- [x] `ideas.research` semanal automática (viene de la Fase 3: hoy es a mano desde /ideas)
- [x] Cola de revisión optimizada para celular
- [x] Bot de Telegram (grammY): revisar, recordatorio de publicación manual, errores, límites de IA
- [x] Vista de jobs (pendientes, fallidos, reintentos)

**Terminado cuando:** el sistema corre en el servidor, llena la semana solo durante la madrugada, y mi único trabajo es aprobar desde el celular y publicar con el recordatorio.

---

## Fase 5 — Publicación automática en TikTok

- [x] Verificar `media.gestorlumus.site` en TikTok (dominio raíz `gestorlumus.site`, en el sandbox)
- [x] Tablas `social_accounts` (tokens cifrados) y `publications`
- [x] Conexión de cuentas de TikTok por OAuth desde el panel
- [x] Adaptador TikTok (modo foto, `PULL_FROM_URL`, 4:5 aceptado en 1080×1350); modo borrador en la bandeja (definitivo, ADR 0017)
- [x] Job `post.publish` idempotente con reintentos; `publish_failed` notificado (y "Reintentar en TikTok")
- [x] Job `tokens.refresh`

**Terminado cuando:** un post aprobado llega solo a su horario a la bandeja de TikTok de la marca, listo para publicar con un toque, y los permisos se renuevan solos (ADR 0017).

---

## Fase 6 — Medición y aprendizaje

- [x] Job `metrics.sync` y tabla `post_metrics` (toda la cuenta: `network_posts` y `audience_snapshots`, ADR 0018)
- [ ] Carga de capturas → extracción con IA → `audience_snapshots` / `post_metrics`
- [x] ~~Página de links pública por marca (`/l/[brand]`) con seguimiento de clics~~ (quitada, ADR 0022)
- [x] ~~Botón de WhatsApp con mensaje precargado que incluye el código del post~~ (quitado con la página, ADR 0022)
- [x] Registro de leads (carga rápida, búsqueda por código de post)
- [ ] Tablero por pilar, tipo de hook, horario y proveedor/modelo de IA (sección Métricas hecha; falta proveedor y lo que traigan los leads)
- [ ] Recomendaciones de horarios y de mezcla; `slots.fill` usa la mezcla ajustada
- [ ] `winners.json` para la generación y reciclado de posts con buen rendimiento (RF-13): los dos necesitan métricas (vienen de la Fase 3). Opcional: importar como ejemplos de estilo las imágenes de posts viejos de RAdev desde Google Drive

**Terminado cuando:** la app me dice qué contenido me trae clientes (RAdev) y registros (Lumus), y ajusta la mezcla en base a eso.

---

## Video — V1 (RAdev Studio, formato documental)

Rama `feat/video-v1`. Detalle de cada tarea: `docs/RADEV-STUDIO-REVISION.md` §7.6; decisión: ADR 0029. Corre en la notebook.

**A. Las oficinas como sistema**
- [x] T1 Docs (ADR 0029, REVISION §7, ARCHITECTURE §14, PRD, PROGRESS)
- [x] T2 `packages/video`: schemas, controles, prompts, descripciones
- [x] T3 `core/videos`: etapas y eventos con tests de invariantes
- [x] T4 `db`: tablas de video, `transitionVideo`, seed de voces (migraciones `0028` y `0029`, aplicadas y probadas contra Postgres local)
- [x] T5 Voz de ElevenLabs en una toma (`packages/ai/src/tts`) — probada con `fetch` falso y con la toma real de la Mona Lisa; la primera llamada real fue en T9, sin errores
- [x] T6 Cliente de Wikimedia Commons con filtro de licencias (probado con respuestas guardadas; la búsqueda real se hizo en T9)
- [x] T7 `apps/video-worker` + oficinas 1 a 5 (hasta el guion) — corredor probado contra la base real con oficinas falsas; las oficinas con Claude y Commons de verdad se prueban en T9
- [x] T8 Oficinas 6 a 8 (voz, render 9:16 y 16:9, publicación) — probadas con fakes; el render probado de verdad con 3 escenas de la Mona Lisa; la voz, la publicación y las imágenes con servicios reales se prueban en T9
- [x] T9 Comando de punta a punta: un video completo sin pantallas — probado con servicios reales (Betty y Barney Hill: 7 corridas de Claude, 1.917 créditos de voz, los dos formatos de 149 s, paquete completo); el operador lo dio por bueno (2026-11-27)

**B. Tu escritorio en la web**
- [x] T10 Diseño visual del estudio y del escritorio (capturas aprobadas el 2026-11-26: el plano del piso, `docs/references/studio/`)
- [x] T11 `/media` con `Range` y ZIP del paquete por streaming
- [x] T12 Panel `/videos`: estudio, nuevo video, aprobar guion y video, descarga del paquete, informes — usado de punta a punta por el operador con el video de D.B. Cooper (2026-11-26)
- [x] Sumado (2026-11-26, pedido del operador): la IA propone temas en "Nuevo video", sin búsqueda web o investigando en la web
- [x] T13 Docker: destino `video-worker` y perfil `video` — probado en amd64 (cuadros con Remotion e ideas con Claude dentro del contenedor) y construido en arm64 (2026-11-27)
- [x] T14 Punta a punta — dos videos desde el panel: D.B. Cooper (historia, 2026-11-26) y el mecanismo de Anticitera (tecnología, 2026-11-27, con una devolución con nota). El operador los dio por buenos sin la prueba de devolver el video para cambiar una imagen

**Terminado cuando:** dos videos de temas distintos salen desde el panel, los apruebo y descargo cada uno como una carpeta con el Short y el normal (video, miniatura y descripción), listos para subir a YouTube y guardar en Drive.

---

## Video — después de V1

- [ ] Formas de contar (ADR 0030): cronología, misterio, contraste y «qué pasó después», elegidas por la oficina de Guion con rotación, selector opcional al crear el video, y control en código de que la forma se cumpla
- [ ] Primero el guion, después las imágenes escena por escena, y una pregunta por video (ADR 0032): programado, falta probarlo con un video real
- [ ] La voz del operador (ADR 0033, parte 1): subir una grabación en el escritorio del guion, Whisper en el `video-worker`; programada, falta probarla con su voz
- [ ] Videos largos (ADR 0033 parte 2 y ADR 0034): solo horizontal, por capítulos, un audio por capítulo, uno por semana
  - [x] L0 Diseño: ADR 0034
  - [x] L1 `videos.length` (migración `0038`), selector en «Nuevo video», formatos según el largo
  - [ ] L2 Investigación (índice + un dossier por capítulo) y Guion por capítulo: programada, falta mostrarle al operador el guion de un tema real
  - [ ] L3 Imágenes por capítulo, sin repetir en todo el video: programada, falta probarla con un video real
  - [ ] L4 Verificación por capítulo y escritorio del guion agrupado: programada, falta mirarla con login y con un video real
  - [ ] L5 Voz por capítulo (IA y propia): programada, falta probarla con un video real y mirarla con login
  - [ ] L6 Render 16:9 con cartel de capítulo, Publicación, descarga y escritorio del video: programada (cartel verificado con un render real), falta la prueba real
  - [ ] L7 Prueba real: un largo de punta a punta
- [ ] «Tu aporte» (ADR 0031): la opinión del operador, escrita en el escritorio del guion, en 1 o 2 escenas en primera persona con el cartel «Opinión»; sin datos nuevos y revisada por la Verificación
- [x] El video en el servidor (ADR 0035): `video-worker` en producción con baja prioridad de CPU y 6 GB de tope, backup sin `media/videos/`
  - [x] Prueba de carga: un render real en el servidor (17 min un corto en los dos formatos, 2,4 GB)
  - [x] Configuración de producción, backup y límite de la caché de construcción
  - [x] Deploy (2026-12-03)
  - [x] Un video real de punta a punta en el servidor (2026-12-03)
- [x] Recreaciones con IA para una escena (ADR 0036, plan aprobado el 2026-12-03; programado el 2026-12-04, probado con login por el operador el 2026-12-09): prompt para ChatGPT armado en código, subir la imagen y ponerla en la escena, crédito «Recreación con IA», nunca la cara de una persona real
- [ ] Control de parecido entre videos del canal (ADR 0038, 2026-12-10): aviso en los dos escritorios y los últimos videos en las instrucciones de Guion y Publicación; checklist en `docs/YOUTUBE-MONETIZACION.md`. Programado y probado contra los 8 videos de la base local; falta mirarlo con login
- [ ] Temas ya hechos en «Nuevo video» (2026-12-08): no mostrar ni volver a proponer ideas con video; lista a mano para lo hecho por fuera. Programado, falta probarlo con login
- [ ] Elegir el formato del video (ADR 0039, 2026-12-11): solo Short (por defecto), solo 16:9 o los dos; solo se hace lo elegido (migración `0044`). Programado; en producción desde el 2026-12-16; falta mirarlo con login y medir el render con el próximo video real
- [ ] Estilos de edición que rotan (ADR 0040, 2026-12-11): cuatro estilos fijos (Archivo, Noticiero, Policial, Crónica), rotación sin repetir los 2 anteriores, elegible en «Nuevo video» y cambiable hasta aprobar
  - [x] S1: el estilo en la composición y el cuadro fijo, *Noticiero* y el comando `styles:preview` para compararlos
  - [x] S2: `videos.style` (migración `0045`), rotación, selector en «Nuevo video», cuadros y Render con el estilo del video, cambio en los dos escritorios (2026-12-14; en producción desde el 2026-12-16, falta probarlo con login)
  - [ ] S3: *Policial* y *Crónica*, cada uno aprobado con capturas

## Video — edición con material propio (ADR 0037, aprobado el 2026-12-09)

- [x] Prueba: un aviso armado con material del operador (`spikes/video-edit`) y `claude -p` armando el plan
- [x] E1 Máquina de estados, tablas y schemas del plan (2026-12-09, migración `0040`)
- [ ] E2 Crear una edición, subir material por partes y prepararlo (y las etapas del editor). Programado el 2026-12-09 (migración `0041`); falta probar la subida con login
- [ ] E3 Primer corte con IA y control; el reproductor en el panel. Programado el 2026-12-09 (migración `0042`); falta mirarlo con login
- [ ] E4 Editor básico: línea de tiempo, encuadre, velocidad y textos. Programado el 2026-12-09 (sin migración); falta probarlo con login
- [ ] E5 Filtros, transiciones y audio (y la tipografía y el logo de la marca). Programado el 2026-12-09 (sin migración); falta probarlo con login
- [ ] E6 Voz y subtítulos. Programado el 2026-12-09 (migración `0043`); voz real probada con la casa, falta probarlo con login
- [ ] E7 Exportar, revisar, descargar y borrar originales. Programado el 2026-12-09 (sin migración); render real probado con la casa, falta probarlo con login
- [x] E8 Prueba real con otro material (2026-12-09: una panadería en 16:9 con material libre de Commons; encontró y arregló tres errores)

### Videos a cámara (segunda versión, aprobada el 2026-12-14)

C1 a C4 en producción desde el 2026-12-16 (`c8d2c56`); exportar todavía no se probó en el servidor.

- [x] C0 Prueba con una grabación real: Whisper, silencios y corte por frases (`spikes/video-camera`, 2026-12-14)
- [x] C1 Elegir «A cámara» al crear, y la transcripción (Whisper con DTW y el modelo grande, también para el audio propio). Hecho el 2026-12-14, en producción desde el 2026-12-16
- [ ] C2 Corte por frases con la IA y sus controles, catálogo de las tomas de apoyo y toma por palabra. Programado y corrido de verdad con la grabación de Parce el 2026-12-15 (migración `0047`); falta mirarlo con login
- [ ] C3 Subtítulos y panel de transcripción en el editor. Programado el 2026-12-15 (sin migración); cuadros reales con Parce, falta probarlo con login
- [ ] C4 Tomas de apoyo que tapan la imagen (y moverlas a mano), acercamientos, transiciones, carteles, gancho arriba, placa final, música, efectos y exportar (como la segunda versión de C0)
  - [ ] C4a La imagen: acercamientos en los cortes y en la palabra fuerte, la cara marcada a mano, cómo entra cada toma y poner, cambiar o sacar tomas a mano. Programado el 2026-12-15 (sin migración); cuadros reales con Parce, falta probarlo con login
  - [ ] C4b Gancho arriba, carteles de enumeración y placa final. Programado el 2026-12-15 (sin migración); cuadros reales con Parce, falta probarlo con login y una corrida de la IA
  - [ ] C4c Música de C0, efectos, sonido de las tomas, tratamiento de la voz y exportar. Programado el 2026-12-15 (sin migración): el sonido en el reproductor (C4c-1) y exportar (C4c-2), probado exportando Parce entero en la fábrica; falta probarlo con login
- [ ] C5 Prueba completa
- [ ] C6 Gráficos animados (aprobada el 2026-12-17)
  - [ ] C6a Pasos que se tildan a medida que los nombra. Programado el 2026-12-17 (sin migración); cuadros reales con Remotion, falta probarlo con login y una corrida de la IA
  - [ ] C6b Comparación: dos tarjetas con foto del catálogo y un «≠». Programado el 2026-12-17 (sin migración); cuadros reales con Remotion, falta probarlo con login y una corrida de la IA
  - [ ] C6c Círculo a mano sobre algo que se ve en una toma quieta o una foto. Programado el 2026-12-17 (sin migración); cuadros reales con Remotion, falta probarlo con login y una corrida de la IA
- [ ] C7 Palabras gigantes detrás de la persona (aprobada el 2026-12-23). Programada el 2026-12-23 (sin migración); falta construir la imagen, una corrida de la IA y una grabación del operador
- [ ] C8 Pantalla partida: la toma en una parte y la persona en la otra (aprobada el 2026-12-23). Programada el 2026-12-23 (sin migración); falta una corrida de la IA y una grabación del operador
- [ ] C9 Estilo sobrio por edición: cámara casi quieta, subtítulos chicos, cortes secos y el logo al lado de la cara (aprobado el 2026-12-23). Programado el 2026-12-23 (sin migración); falta una corrida de la IA y una grabación del operador
- [ ] C10 Varias grabaciones por edición (sentado y parado, por ejemplo), hasta 4 (aprobada el 2026-12-23). Programada el 2026-12-23 (sin migración); falta una corrida de Whisper y de la IA y grabaciones del operador
- [ ] G Guion para grabar (ADR 0044), en los videos a cámara
  - [ ] G1 La IA escribe el guion (largo, nota, voz de la marca, guías «Guion para grabar»), con control de forma y números; se edita, se piden cambios y tiene versiones. Programado el 2026-12-17 (migración `0050`); probado con el recorrido de Playwright y con dos corridas reales de la IA
  - [ ] G2 Teleprompter en el celular (pantalla completa, velocidad, pausa, pantalla siempre prendida). Programado el 2026-12-17; probado con el recorrido de Playwright y en tamaño de celular
  - [ ] G3 El corte usa el guion como «lo que pensaba decir». Programado el 2026-12-17; probado con el recorrido de Playwright y con un corte real de la IA sobre una grabación de prueba
- [ ] P Paquete para publicar una edición aprobada (ADR 0045): título, descripción, hashtags, portada y ZIP. Programado el 2026-12-23 (migración `0051`); portadas reales con Remotion y panel con el recorrido de Playwright; falta aplicar la migración, una corrida de la IA y el visto bueno del operador
- [ ] T Tramos fijos de la marca (ADR 0046)
  - [ ] T1 La frase fija de la placa final, en los videos a cámara. Programada el 2026-12-23 (migración `0052`); falta que la vea el operador
  - [ ] T2 Clips fijos: intro (apagada por defecto) y cierre en video, de hasta 5 segundos. Esperan los clips del operador
  - [ ] T3 Lo mismo en las ediciones por tomas
- [ ] Z Edición profesional en los videos a cámara (pedido del operador, 2026-12-23)
  - [ ] Z1 Tipografías combinadas (ADR 0047). Programadas el 2026-12-23 (migración `0053`); falta que las vea el operador en un video entero
  - [ ] Z2 Animaciones de texto (ADR 0048). Programadas el 2026-12-23 (sin migración); falta que las vea el operador
  - [ ] Z3 Cámara y transiciones: el estilo «Con energía» (ADR 0049). Programado el 2026-12-23 (sin migración); falta que lo vea el operador
  - [ ] Z4 Más efectos de sonido, en tres juegos (ADR 0050). Programado el 2026-12-23 (sin migración); falta que lo escuche el operador
  - [ ] Z5 Formato «Panel», cierre sobre la persona, comienzo con promesa y menos efectos (ADR 0054). P1 a P6 programadas el 2026-12-30 (sin migración); falta que el operador vea un video completo y una grabación con un tema real
- [ ] K Color del material (ADR 0043), elegido por el operador
  - [ ] K1 Temperatura, intensidad, contraste y brillo, con estilos listos y «Ver sin color». Programado el 2026-12-17 (sin migración); cuadros reales con Remotion, en producción; panel probado con el recorrido de Playwright (2026-12-17)
  - [ ] K2 Por color (verdes, azules, rojos) y los blancos. Programado el 2026-12-17 (sin migración); cuadros reales con Remotion; en producción; falta mover sus controles con login
  - [ ] K3 Un color por defecto por marca. Programado el 2026-12-17 (migración `0049`); probado contra Postgres (PGlite), en producción; panel probado con el recorrido de Playwright (2026-12-17)
- [ ] Guías del operador (skills como texto, ADR 0041): para una marca o para todas, por trabajo, con versiones. Programado el 2026-12-17 (migración `0048`); probado contra Postgres (PGlite) y el panel con el recorrido de Playwright (2026-12-17); falta una corrida de la IA con una guía
- [ ] Copia para el amigo sin los datos de RAdev y Lumus (ADR 0041)
- [x] Recorrido del panel con Playwright (2026-12-17): base propia en memoria, login de prueba, sin worker; páginas del estudio, Guías y color. Sumarle un recorrido a cada parte nueva del panel

## Después de la v1

- Instagram (el formato ya es 4:5)
- LinkedIn
- Tipo de slide `code`
- Presets de estilo adicionales
- Video: **convertir nuestros carruseles en video** para TikTok (idea del 2026-09-28, a evaluar después de la Fase 5). Las slides ya renderizadas, con una narración por TTS, subtítulos sincronizados y música, armado con ffmpeg en el worker. Mantiene la identidad de marca (nada de clips de stock genéricos) y el costo bajo. Referencia: MoneyPrinterTurbo (guion → voz → subtítulos → clips → música → render). Antes de decidir: el costo de ffmpeg en el servidor gratuito (2 OCPU), un TTS gratuito y estable en español (Edge TTS no es una API oficial) y la licencia si se reusa código
- Múltiples usuarios con permisos por marca
- TikTok con publicación directa, sin pasar por la bandeja (ADR 0017: hoy se prefiere revisar antes de publicar): pantalla de publicación según las pautas de UX de TikTok (cuenta, privacidad sin valor por defecto, comentarios/dúo/stitch, contenido comercial, vista previa, consentimiento de música) y revisión + auditoría de la app con video de demo. Solo si el sandbox deja de alcanzar o se quiere publicar sin abrir la app
