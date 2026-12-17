# ADR 0044 — Guion para grabar

- Fecha: 2026-12-17
- Estado: **aceptada** (el operador eligió el orden: este primero, después el paquete para publicar, los tramos fijos y las guías desde los pedidos).

## Contexto
En los videos a cámara (ADR 0037) el operador graba improvisando y la IA corta después. Quiere llegar a la grabación con lo que va a decir: un gancho, unos puntos y un cierre, en su voz y siguiendo sus guías (ADR 0041), del largo justo, y leerlo mientras graba.

## Decisión
- **Dónde:** en la edición a cámara, en el paso «Subí el material», antes de grabar. Creás la edición con el tema → «Guion para grabar» → lo leés en el teleprompter → subís la grabación → la IA corta sabiendo qué querías decir.
- **G1, la IA escribe el guion.** El operador elige el largo (30, 45, 60 o 90 s) y una nota opcional. Lo escribe el `video-worker` (trabajo `edit.script`, tarea de IA `edit.script`; la web solo encola, regla 5) con el pedido y los datos de la edición, la voz de la marca y las guías del trabajo nuevo **«Guion para grabar»** (`recording`), propias y separadas de las del corte (decidido por el operador). Es un documento de la edición (`script`) con versiones: se edita a mano, se le piden cambios y se vuelve a una versión anterior. Lo que está pidiendo y si falló vive en `edits.script_request`.
- **Para decir, no para leer:** frases cortas, como se habla, sin saludos; el código controla que haya gancho primero, cierre al final y puntos en el medio, y que el largo entre en lo pedido a **2,5 palabras por segundo** (~150 por minuto, el ritmo de una charla), con un 25 % de margen.
- **Los números (regla 9):** toda cifra del guion tiene que estar en el pedido o en «Tus datos». El control mira las cifras con dígitos y las escritas con letras desde diez (`diez`, `cien`, `mil`…): «tres cosas» no es un dato, «quinientos mil pesos» sí. Si la IA inventa una, se le pide corregirla una vez; si insiste, el guion no se guarda.
- **G2, el teleprompter:** a pantalla completa en el navegador del celular, letra grande, desplazamiento con velocidad ajustable, pausa con un toque y la pantalla que no se apaga (Wake Lock). Se graba con otro aparato; grabar adentro del panel queda afuera.
- **G3, el corte usa el guion:** la IA que corta lo recibe como «lo que pensaba decir» (puede haber improvisado), para elegir la mejor toma de una frase repetida y no cortar una idea por la mitad.

## Alternativas descartadas
- **Usar las guías de «Corte a cámara»:** mezcla reglas de cómo escribir con reglas de cómo cortar; el operador prefirió un tipo propio.
- **Grabar dentro del panel:** el teleprompter y la cámara en el mismo celular necesitan una app; el navegador alcanza para leer.

## Consecuencias
- Migración que solo agrega `edits.script_request` y amplía los controles de la tarea de IA, el tipo de documento y el trabajo de las guías.
- La ruta de IA `edit.script` la agrega el seed en el próximo deploy (Claude, sin respaldo).
