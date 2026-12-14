# 0039 — El operador elige el formato del video

**Estado:** aceptada · 2026-12-11 · cambia el punto 2 de 0029 (cada video sale en dos formatos)

**Contexto.** Desde el ADR 0029 cada video corto sale en dos formatos del mismo guion: Short (9:16) y normal (16:9). Las dos versiones pasan por todo: la Verificación dibuja y le muestra a la IA los cuadros de los dos, Render renderiza dos videos, y Publicación arma dos miniaturas y dos descripciones. En el servidor, el render de los dos tarda unos 17 minutos (ADR 0035). El operador sube casi siempre solo el Short, así que el 16:9 se hace y no se usa.

**Decisión** (aprobada por el operador el 2026-12-11).
1. **En «Nuevo video» se elige el formato:** *Solo Short*, *Solo 16:9* o *Los dos*. Viene marcado **Solo Short**, que es lo que el operador usa.
2. **Se elige una sola vez**, al crear el video, igual que la duración. No cambia después: sumar el otro formato a un video aprobado obliga a renderizar otra vez y a rehacer el paquete.
3. **Solo se hace lo elegido.** `formatsFor(video)` (`packages/core`) es la única regla: la usan la Verificación (cuadros y lo que mira la IA), el escritorio del guion, Render, Publicación, el escritorio del video, la descarga y el comando de la terminal.
   - **Solo Short:** sin capítulos (son del 16:9; la IA no los propone), solo la descripción con #Shorts y la miniatura vertical. El paquete trae solo `short/`.
   - **Solo 16:9:** con capítulos, la descripción completa y la miniatura horizontal. El paquete trae solo `normal/`.
   - **Los dos:** como antes.
4. **Un video largo sigue siendo solo 16:9** (ADR 0034), elija lo que elija.
5. **Columna `videos.formats`** (`9x16`, `16x9` o `both`), migración `0044`, que solo agrega. Los videos hechos antes quedan en `both`, que es como salieron. En la terminal: `--format 9x16|16x9|both` (por defecto, el mismo que el panel).

**Alternativas.**
- **Seguir con los dos siempre:** es lo más simple, pero gasta la mitad del render en algo que no se sube.
- **Elegirlo al aprobar el guion:** el guion y la Verificación ya habrían trabajado con los dos formatos. Además, el encuadre se piensa en vertical igual.
- **Poder sumar el otro formato después:** útil si un Short sale muy bueno, pero hay que renderizar otra vez y rehacer el paquete. Queda para cuando haga falta.

**Consecuencias.**
- Un video solo Short se renderiza en la mitad del tiempo (en el servidor, unos 8 o 9 min en vez de ~17; a medir) y la Verificación le manda a la IA la mitad de los cuadros.
- El documento `package` tiene solo lo de sus formatos: `descriptionNormal`, `descriptionShort` y cada miniatura son opcionales, con al menos una descripción y una miniatura. La publicación guardada acepta de 0 a 8 capítulos (`packagePublicationSchema`). Esto también arregla que un largo de 3 capítulos no pasaba la validación de la web, que pedía al menos 4.
- El guion se escribe igual: el encuadre se piensa en vertical y en horizontal se abre (ADR 0029).
