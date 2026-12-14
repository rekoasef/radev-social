# 0038 — Control de parecido entre videos del canal

**Estado:** aceptada · 2026-12-10 · amplía 0030 (formas de contar) y 0029 (oficinas de Guion y Publicación)

**Contexto.** YouTube no monetiza el contenido «no auténtico»: videos producidos en serie que «parecen hechos con una plantilla» o que se sienten repetidos al ver varios seguidos del mismo canal. Quien revisa es una persona y mira el canal entero, no un video suelto (PROGRESS, «Monetización de YouTube…», ideas 4 y 6). Las formas de contar (ADR 0030) cambian la estructura del guion, pero nada miraba el título, la miniatura, la primera y la última frase ni las imágenes repetidas.

Con los 8 videos de la base local (2026-12-10): **todas las miniaturas llevaban la etiqueta «CASO REAL»** (copiada del ejemplo de las instrucciones de Publicación) y **6 de los 8 títulos tenían la forma «Nombre: frase»** («Vasa: el buque…», «D.B. Cooper: el secuestro…»). Dos videos arrancaban con «El 7 de noviembre de…» y «El 19 de mayo de…».

**Decisión** (elegida con el operador el 2026-12-10).
1. **Un control en código, sin IA y sin costo** (`packages/video/src/similarity.ts`). Compara la «huella» de un video con la de los **últimos 10 del mismo canal** (la misma marca, o ninguna para los dos; los descartados no cuentan):
   - **De a pares:** el título empieza igual (3 primeras palabras) o tiene casi las mismas palabras; la miniatura dice casi lo mismo; arranca o cierra igual (4 primeras palabras, o casi las mismas); el gancho de la descripción se parece mucho; la misma forma con las mismas escenas en el mismo orden; 3 o más imágenes de Commons repetidas.
   - **En el canal:** la misma forma, la misma etiqueta de miniatura o la misma forma de título («Nombre: frase», una pregunta) en más de la mitad de los videos, desde 4.
   - **Compara palabras, no ideas.** Usa la similitud de Jaccard (palabras en común sobre el total, sin artículos ni números) y el comienzo de cada texto con los números y los meses como comodín: «El 17 de mayo» y «El 4 de diciembre» arrancan igual. Dos títulos que dicen lo mismo con otras palabras no se marcan.
2. **Solo avisa.** El aviso sale arriba del escritorio del guion y del escritorio del video, con el título de cada video parecido (con enlace) y por qué. No frena nada ni le devuelve el trabajo a la IA: si el operador quiere cambiarlo, devuelve el guion o el video con una nota.
3. **Prevención en las instrucciones.** La oficina de Guion recibe los títulos, las primeras frases y las preguntas finales de los últimos 6 videos del canal; la de Publicación, los títulos, las miniaturas y los ganchos. Las dos tienen la orden de no repetir esas estructuras. Va solo en el primer pedido (las correcciones no lo necesitan): unos cientos de tokens por video.
4. **Lo que se compara se lee de la base** (`listChannelVideoDocs`, `getChannelVideoDocs`): el último `script` (o el `draft`), la `publication` del último `package` y, de `images`, solo el id y la página de Commons de cada imagen (las recreaciones no cuentan). La web calcula el aviso al mostrar el escritorio, contra los videos hechos antes que ese.

**Alternativas.**
- **Devolverle a la IA lo que se parece, como el largo o los números:** gasta una vuelta más y el parecido es difuso; un falso aviso costaría tokens. El operador eligió solo avisar.
- **Que una IA juzgue el parecido:** entendería ideas y no solo palabras, pero gasta en cada video y no se puede testear igual.
- **Aviso de ritmo** (4 o más videos por semana): el operador lo dejó afuera.

**Consecuencias.**
- Sin migración. Una consulta más por escritorio abierto (10 videos, sin traer las imágenes enteras).
- Los videos largos no reciben la prevención en el guion (se escribe por capítulos), pero sí en Publicación y en el aviso.
- La etiqueta de la miniatura se compara aparte: un año o una etiqueta pueden repetirse a propósito. Si el operador quiere una etiqueta fija de serie, hay que sacarla del control y de la orden (pendiente de decidir: ver PROGRESS).
- Los umbrales (`ALIKE`, `SAME_START`, `SHARED_IMAGES`, `MOST`) son constantes con tests; se ajustan si avisa de más o de menos.
- El control ayuda, pero no garantiza la monetización.
