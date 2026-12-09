# ADR 0037 — Edición de video con material propio

- Fecha: 2026-12-08
- Estado: **aprobada** (2026-12-09)
- Amplía el ADR 0029 (RAdev Studio hasta acá solo **crea** videos).

## Contexto

El operador (y un amigo suyo) quieren editar material propio: subir videos, fotos y audio, explicar qué quieren y recibir el video armado. La prueba `spikes/video-edit` (aviso de una casa, 25 s) mostró que con Remotion y ffmpeg el resultado gusta. Dejar que `claude -p` arme el plan solo mostró sus límites: dijo que se veían cosas que no se ven (un quincho, una parrilla) y dio por hecha una acción que no estaba en el tramo. Un segundo control marcó parte de esos errores, no todos.

## Decisión

### Flujo
1. **Subir** el material y **explicar** qué se quiere (texto libre) más los **datos** (precio, comodidades, contacto).
2. La IA **cuenta su plan, sin generar nada**: idea, escenas con miniatura, relato, textos, qué falta y qué no usa. El control marca las dudas **a la vista del operador**; no se corrige solo.
3. El operador **pide cambios** (la IA rehace el plan) o **edita a mano**, hasta dar el **OK**.
4. Recién ahí: voz y render.
5. **Mirar el video y corregir** a mano o pidiéndole a la IA. Aprobar y descargar.

### Reglas
- Los datos salen solo de lo que cargó el operador (regla 9).
- Algo sin toma **puede aparecer como cartel** sobre otra imagen. La voz y los textos **nunca** dicen que se está viendo.
- Nada se genera sin el OK del plan.
- El plan se valida con Zod, y que cada tramo exista en su archivo lo controla el código (regla 4).

### Alcance de la primera versión
- **Videos por tomas** (como la casa). A cámara (con transcripción, cortes y subtítulos) es la segunda versión.
- Vertical u horizontal, de 10 a 90 s.
- Se sube: videos, fotos, logo, música y un audio de voz. La voz es una de tres: de ElevenLabs, el audio subido o ninguna. Sin música subida, una generada por código.
- Editar a mano es **editar la lista de escenas**: texto, orden, borrar, otra toma, desde qué segundo, duración, volumen de la música. Sin línea de tiempo.
- Marca opcional: colores, tipografía y logo salen de la marca (regla 6); sin marca, un estilo neutro.

### Dónde vive
- **Tablas aparte** de las de creación: `edits` (pedido, marca, formato, etapa), `edit_assets` (archivo, tipo, duración, medidas, miniaturas) y `edit_documents` (plan, control, voz, render, versionados). La tabla `videos` tiene etapas propias de los documentales y mezclarlas complicaría las dos.
- **Máquina de estados** propia en `core`: `uploading → preparing → planning → plan_review → voicing → rendering → in_review → approved` (y `archived`).
- Los trabajos son colas nuevas del `video-worker`. La web solo guarda archivos y encola (regla 5). **Un render a la vez** (el servidor tiene 2 núcleos).
- **IA:** tareas `edit.plan` y `edit.check` en Ruteo de IA, con `claude -p` fuera del repo (regla 7).

### Archivos
- En `media/edits/<id>/`, **fuera del backup** (como `media/videos/`).
- Hasta 500 MB por archivo y 2 GB por edición. Al servidor le quedan 75 GB libres (2026-12-08).
- Los **originales se borran 7 días después de aprobar**, con aviso en el panel. El video final queda.
- **Aviso de espacio:** cuando al servidor le quedan **menos de 15 GB libres**, el panel lo avisa y recomienda borrar archivos viejos o sin uso de `media/`. No borra nada solo.
- Espacio medido el 2026-12-09: 74 GB libres de 96 (~50 GB útiles dejando margen): ~25 ediciones de 1 GB a la vez, ~12 en el peor caso (2 GB más la copia preparada).

## Consecuencias
- Un video puede pedir varias vueltas de plan. Medido con 6 tomas: plan ~USD 0,15 de lista y control ~USD 0,12, de la suscripción.
- Después de borrar los originales, esa edición ya no se puede volver a renderizar.
- La calidad depende del material: la IA no puede mostrar lo que no se grabó.

## Queda afuera
Línea de tiempo, texto detrás de la persona, publicar solo en redes, instalaciones para otros clientes (se decide después).

## Etapas
- **E1** Máquina de estados, tablas y schemas del plan.
- **E2** Crear una edición y subir material; el worker lo prepara (HDR a SDR, miniaturas).
- **E3** Plan y control, con el escritorio del plan: pedir cambios y dar el OK.
- **E4** Voz y render.
- **E5** Escritorio del video: correcciones a mano y por IA, descarga y borrado de originales.
- **E6** Prueba real con otro material, distinto al de la casa.
