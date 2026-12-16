# ADR 0042 — Dos espacios en el panel: Carruseles y Estudio

- Fecha: 2026-12-16
- Estado: **aceptada** (el operador eligió la opción, los nombres, Inicio y la pestaña propia el 2026-12-16)

## Contexto
El panel tenía una sola barra con nueve secciones. Cinco eran solo de carruseles (Revisar, Posts, Ideas, Calendario, Métricas) y «Videos», con «Editar mi material» adentro (ADR 0037), era una más entre ellas. Para el operador, eran dos sistemas distintos metidos uno dentro del otro.

Por dentro ya estaban separados: `packages/slides` y `apps/worker` para los carruseles, `packages/video` y `apps/video-worker` para los videos, con tablas propias. Lo único mezclado era la web.

## Decisión
- El panel tiene **dos espacios** con un selector arriba, al lado del logo: **Carruseles · Estudio**. Cada uno tiene su propia barra de secciones (y su dock en el celular):
  - Carruseles: Inicio, Revisar, Posts, Ideas, Calendario, Métricas.
  - Estudio: Videos y Editar mi material. Las oficinas (`/videos/offices/<oficina>`) siguen dentro de Videos: se abren desde el plano.
- **Compartido** entre los dos: Marcas y Ajustes (en la barra de arriba en la PC; en el celular, en el menú del operador), la marca activa, el login, la base, los trabajos y el servidor.
- Inicio (`/`) es la portada de Carruseles. El selector lleva al Estudio a `/videos`.
- El botón de cada espacio suma lo que espera en sus secciones (posts por revisar, videos que esperan al operador), así el otro espacio no se olvida.
- En el código, las páginas de cada espacio viven en su **grupo de rutas**: `app/(panel)/(carousels)/` y `app/(panel)/(studio)/`. Marcas y Ajustes quedan en `app/(panel)/`, cuyo layout es lo compartido (login obligatorio y barra de arriba). Las URL no cambian.
- Los espacios y sus secciones se definen en `apps/web/components/panel/sections.ts` (`panelSpaces`, `sharedSections`). El espacio de una página sale de su URL (`spaceOf`). Las páginas compartidas no tienen espacio y muestran sus propias secciones.
- Reemplaza, del ADR 0037, «botón "Editar mi material" dentro de Videos, sin sección nueva en el menú».

## Alternativas descartadas
- **Una web aparte para el Estudio** (`apps/studio`, con su subdominio): sería otro contenedor, otra configuración de Caddy, otra OAuth App de GitHub y otro deploy, todo para una separación que hoy es solo de navegación. Se revisa si el Estudio se instala por separado para otros (ADR 0041).
- **Solo reordenar la barra:** no resolvía la sensación de que un sistema está metido dentro del otro.

## Consecuencias
- La barra de cada espacio dibuja una sola vez, en la barra de arriba del layout compartido: tiene que quedar fija al bajar, así que no la dibuja el layout de cada grupo. Los grupos separan las carpetas.
- Los imports de las Server Actions incluyen el grupo (`@/app/(panel)/(studio)/videos/actions`).
- Una sección nueva se suma en `sections.ts` y su página en la carpeta de su espacio.
