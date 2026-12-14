# 0040 — Estilos de edición que rotan

**Estado:** aceptada · 2026-12-11 · amplía 0029 (oficina de Render) y 0030 (rotación)

**Contexto.** Las formas de contar (ADR 0030) hacen que cada guion avance distinto, y el control de parecido (ADR 0038) cuida los textos. Pero **lo visual sale igual en todos los videos**: el mismo zoom lento que arranca y frena suave, el mismo fundido de 8 cuadros entre escenas, el mismo color (un poco de sepia, más contraste, más oscuro) y la misma viñeta. También se repiten los subtítulos karaoke en la misma franja y los carteles con el mismo panel oscuro con borde rojo ladrillo. Con veinte videos el canal se ve hecho con molde, y YouTube revisa el canal entero para decidir si es contenido «repetitivo o producido en masa». El operador lo pidió el 2026-12-10: que la edición también rote.

**Decisión.**
1. **Pocos estilos fijos y con nombre, en el código.** Cada estilo cambia **cinco cosas a la vez**, para que la diferencia se note y las piezas combinen: el **color** de la foto, la **entrada** de cada escena (fundido, corte seco o destello), el **movimiento** del zoom (suave o parejo), los **subtítulos** (karaoke completo o palabra por palabra, franja, mayúsculas, color de la palabra clave) y los **carteles** (tarjeta o zócalo, fondo, color del borde, esquinas, cómo entran, color de acento). También usan ese acento el cartel «Opinión» y el de capítulo. Son *presets de estilo* del canal, no datos de una marca: no van en la base (regla 6). Los propone el código y se miran con capturas antes de sumarlos.
2. **Los primeros cuatro:**

| Estilo | Color | Entrada | Zoom | Subtítulos | Carteles |
|---|---|---|---|---|---|
| **Archivo** (el de hoy) | Sepia suave, viñeta marcada | Fundido corto | Suave | Karaoke completo en franja redondeada, clave en caja azul | Panel oscuro, borde izquierdo ladrillo, acento ocre, suben |
| **Noticiero** | Frío y contrastado, viñeta leve | Corte seco | Parejo | Palabra por palabra, mayúsculas, franja recta, clave en azul | Zócalo pegado al borde: franja azul con el dato y otra azul noche con el detalle, se despliega desde la izquierda (ajustado el 2026-12-14) |
| **Policial** | Blanco y negro con acento rojo | Destello | Más marcado | Palabra por palabra, clave en rojo | Panel negro, borde rojo |
| **Crónica** | Cálido | Fundido largo | Suave | Karaoke abajo y más chico | Panel claro, acento cálido |

   Se programan de a uno: cada estilo nuevo se compara con *Archivo* en la misma escena (captura de cada uno) y entra si el operador lo aprueba. La tabla sirve de guía para los que faltan, no es definitiva.
3. **Rota solo.** Al crear el video, el código elige un estilo que no sea el de los **2 videos anteriores**, sin contar los descartados (como las formas de contar, ADR 0030). En «Nuevo video» se ve el que tocó y se puede cambiar.
4. **Se puede cambiar después, hasta aprobar el video.** No gasta tokens ni voz: cambia los cuadros de la Verificación y obliga a renderizar de nuevo. Se cambia en el escritorio del video.
5. **Queda fijo, como identidad del canal:** la tipografía (Inter Tight), los créditos de las imágenes, el cierre y las miniaturas. La miniatura tiene su propia discusión (el «CASO REAL» del ADR 0038).
6. **Sin música por ahora.** Sumarla cambia cómo se oye el video, no solo cómo se ve, y hay que ajustar el volumen debajo de la voz. Puede ser parte de cada estilo más adelante (la música por código del editor, ADR 0037).
7. **Los tiempos no cambian.** Ningún estilo suma ni quita cuadros: las entradas pasan dentro de la escena. La duración del video, la voz y los capítulos quedan igual con cualquier estilo.

**Alternativas.**
- **Variar cada pieza al azar por separado** (color de uno, subtítulos de otro): da combinaciones que no combinan y no se pueden revisar todas. Con estilos cerrados, cada uno se mira entero una vez.
- **Que la IA elija el estilo según el tema:** gasta tokens en algo que el código resuelve, y tiende a elegir siempre lo mismo para temas parecidos.
- **Que el operador elija siempre:** suma una decisión por video. Queda como opción, no como regla.
- **Llevar los estilos a la base y editarlos desde el panel:** es mucho más trabajo y no lo necesita un solo canal. Si aparece otro canal de video, se revisa.

**Consecuencias.**
- La composición `photos` y el cuadro fijo (`frame`) reciben `style`; sin él, *Archivo*. Los videos y cuadros que ya existen no cambian.
- El cuadro fijo lleva el estilo en su nombre solo si no es *Archivo*, así los cuadros ya dibujados siguen sirviendo.
- `videos.style` guarda el estilo de cada video (una migración que solo agrega la columna; los viejos quedan en *Archivo*).
- Publicación reutiliza su documento si el guion y los formatos no cambiaron y no hay nota del operador: sin eso, cada cambio de estilo volvía a usar la IA.
- La rotación elige el que hace más que no se usa (2026-12-14): cumple «sin repetir los 2 anteriores» y pasa por todos.
- Hay un comando para diseñar estilos sin gastar nada: dibuja la misma escena de un video local con cada estilo.
