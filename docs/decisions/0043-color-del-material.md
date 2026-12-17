# ADR 0043 — El color del material, en el navegador

- Fecha: 2026-12-17
- Estado: **aceptada**; K1, K2 y K3 programadas el 2026-12-17.

## Contexto
El operador quiere corregir el color de sus videos: más cálido o más frío, más vivo o más apagado, el verde del pasto más verde, los blancos más blancos. No puede ser una guía (ADR 0041): la IA no tiene ningún control de color. Es su gusto, así que lo elige él en el panel.

## Decisión
- **Solo el material del operador** (la grabación, las tomas y las fotos de una edición, ADR 0037). Nunca los textos, los gráficos ni el logo: los colores de la marca no cambian. Los videos documentales (imágenes de archivo) quedan afuera por ahora.
- **Se aplica en la composición, con un filtro SVG** (`feColorMatrix`), no con ffmpeg. El reproductor del panel y el render son el mismo Chrome: lo que se ve es lo que sale, y cambia **al instante** al mover un control. Sin copias nuevas, sin disco extra y sin otro trabajo en la cola. Decidido por el operador el 2026-12-17, sobre el plan que proponía ffmpeg.
- **Lo elige el operador, no la IA.** Va en el plan (`color`, opcional: sin elegir, como se filmó) y un corte nuevo de la IA lo conserva; la IA no lo ve.
- **Estilos listos** para empezar (Natural, Cálido, Frío, Vivo, Suave) y cada control a mano, de −100 a +100. «Ver sin color» muestra el material como se filmó, solo en el reproductor.

## Alternativas descartadas
- **ffmpeg** (copias «con color» de cada archivo, hechas por el worker): más preciso para tocar un solo color, pero cada cambio espera segundos o minutos por archivo, duplica el disco y el panel solo podría mostrar unos cuadros de antes y después.

## Consecuencias
- **K1** (esta): temperatura, intensidad, contraste y brillo, una sola matriz de color.
- **K2**: por color (verdes, azules, rojos) y los blancos. En el navegador se hace con una máscara por color, un poco menos fina que ffmpeg: la máscara vale 1 donde un canal le gana a los otros dos (`c − ½·otros`, por 4) y baja de a poco donde no; la versión cambiada se pega sobre la anterior solo a través de ella. Los blancos usan una máscara de brillo (de 0,7 a 0,95). «Más blancos» lleva lo casi blanco hacia el blanco puro (le saca el tinte); «crema», un poco más rojo y menos azul. La primera versión (más azul) dejaba el techo de la prueba celeste: se cambió al ver el render. Tocar los blancos cambia **todos** los blancos del cuadro (dientes, remeras, paredes): blanquear solo los dientes necesitaría detectarlos en cada cuadro y queda afuera.
- **K3**: un color por defecto por marca (`brands.footage_color`, migración `0049` que solo agrega una columna). **Se elige en una edición, viendo el video** («Guardar como el de la marca»), no en la página de la marca, donde no hay video para mirarlo; ahí se ve cuál es y se puede sacar. Solo lo toma el **primer** corte de cada edición nueva: las que ya existen conservan el suyo.
