# ADR 0041 — Skills por marca, como texto

- Fecha: 2026-12-14
- Estado: **aprobada en lo general** (2026-12-14); **programada como «Guías» el 2026-12-17**, con una ampliación (abajo).

## Contexto
El operador quiere instalarle la plataforma a un amigo (marca Parce): su copia del repo, con Docker, su `.env` y su propio Claude. El amigo está armando skills en su Claude (guion, video) y quiere que los videos de la plataforma las usen.

Hoy no pasaría: `claude -p` corre en una carpeta vacía, con un `HOME` propio y solo con nuestras instrucciones (ADR 0005). No ve las skills instaladas en la máquina, y está bien que sea así: el resultado no depende de la máquina, gasta menos y no accede a secretos.

## Decisión
- Una skill es **un texto con criterio** (cómo escribe, qué ganchos usa, qué ritmo quiere) que se carga desde el panel, en la marca: se pega o se sube su `SKILL.md`.
- Se guarda en la base, con versiones, como los documentos de la marca (regla 6), y se puede apagar.
- Se elige **dónde se usa**: guion, corte, gráficos, títulos. Solo viaja en los pedidos de esas tareas.
- Va **después** de las instrucciones de la plataforma, que mandan si se contradicen. Los controles no cambian: Zod, los del código y los números solo de datos provistos (reglas 4 y 9).
- **No se ejecuta nada**: ni scripts, ni herramientas, ni servidores MCP. Si una skill trae un programa útil, se programa como función de la plataforma.
- Antes de dar por buena una skill, se compara el mismo video con y sin ella.

## Alternativas descartadas
- **Que `claude -p` cargue las skills de la máquina:** rompe el aislamiento del ADR 0005, cambia el resultado según dónde corra y deja ejecutar código ajeno al lado de los datos.
- **Que la plataforma cree skills sola:** no hay con qué medir si mejoran. Se revisa cuando haya varias en uso.

## Consecuencias
- Cada skill suma tokens en cada pedido donde se usa: hace falta un límite de largo.
- Se programa con C2 (corte por frases, ADR 0037) o después, no antes.

## Programada: las Guías (2026-12-17)
El operador quiere lo mismo para él, no solo para el amigo: escribir su criterio a medida que ve videos que no le gustan («cortes más dinámicos», «nunca cortes el precio») y que la IA lo siga en todos los videos que vengan, aportando lo suyo en lo que la guía no dice. Por eso se llaman **guías** y no skills, y se amplía la decisión:
- **Una guía es para una marca o para todas.** Las de todas las leen también los videos sin marca. Así cubre a Parce (sus guías, en su marca) y al operador (las suyas, generales).
- **Se aplican solas**, sin elegirlas en cada video (decidido por el operador): cada pedido lee las guías **activas** de su trabajo, para todas las marcas o para la suya.
- **Trabajos:** ideas de videos, guion (corto y largo), imágenes, título y descripción, corte a cámara (incluye los gráficos, que van en el mismo pedido) y edición de tomas. Solo los pedidos que escriben o eligen: ni la investigación, ni la verificación de hechos, ni los controles del corte, ni los pedidos chicos (describir tomas, ubicar el círculo).
- **Límites:** 3.000 caracteres por guía y 6 activas por trabajo, contando las de todas las marcas. Se puede pegar una `SKILL.md`: el encabezado (`---` … `---`) se saca solo.
- **Cada pedido guarda qué guías leyó y en qué versión** (`generation_runs.guides`), para saber con qué criterio salió un video. Las ideas no tienen esa fila (usan `video_idea_requests`): leen las guías pero no lo registran.
- **«Guardar como guía»** junto a lo que se le pidió a la IA en una edición: abre una guía nueva con ese pedido, para que valga en todos los videos y no solo en ese.
  - **Ampliado el 2026-12-23 (P1):** también en el guion para grabar, en el texto para publicar y en los documentales (las notas con las que se devolvió al guion). La guía arranca con la marca del video.
  - **«Redactar como regla» (P2, 2026-12-23):** en una guía nueva, la IA pasa lo escrito a reglas claras y propone el título (tarea `guide.draft`, tabla `guide_drafts`, migración `0054`). Vuelve al formulario y no se guarda solo; se puede recuperar el texto propio. El código rechaza cualquier número que el operador no haya escrito.
  - Queda para después sugerir una guía cuando un pedido se repite (P3, nunca activada sola).
- **Lo que una guía pidió y no se pudo hacer, se dice** (2026-12-23): en el corte a cámara, la IA lo escribe en las dudas («De tu guía: …»). Los demás trabajos no tienen dudas en el panel.
- El color (más cálido, los verdes, los blancos) **no** es una guía: la IA no tiene un control de color. Va como función propia, aparte. **Cambiado por el ADR 0053 (D1, 2026-12-28):** la IA elige brillo, contraste, temperatura y saturación cuando una orden de la grabación o una guía lo pide.

- **Guías que vienen con el repo (2026-12-30):** `seeds/guides/*.md`, para todas las marcas. Se cargan a mano con `pnpm --filter @radev/db guides:load`, aparte del seed: ese corre en cada arranque y volvería a crear una guía borrada. La que ya está no se toca.

## Antes de pasarle el repo al amigo
- El seed crea RAdev y Lumus, y `seeds/brands` trae sus voces, precios y casos (también en el historial de git). Su copia no puede llevarlos.
- `CLAUDE.md` y el PRD hablan de un solo operador: cada instalación sigue siendo de uno solo, con su base y sus credenciales.
- Sin decidir: cómo recibe las actualizaciones y quién lo ayuda si algo falla.
