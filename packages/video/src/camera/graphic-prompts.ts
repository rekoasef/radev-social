// How a graphic is asked for (ADR 0053, D5): one request draws it, another looks at it drawn.
import { z } from "zod";
import { GRAPHIC_ICONS } from "./graphic-icons";
import { type GraphicBrief, type GraphicDesign, graphicDesignSchema } from "./graphics";

export const GRAPHIC_RULES = `# Diseñador de gráficos animados
Una persona habla a cámara y, durante unos segundos, un gráfico animado aparece sobre el video para que se ENTIENDA lo que dice. Diseñás ese gráfico. \`momento.json\` trae qué tiene que explicar (\`shows\`), cuánto dura, y las palabras que se dicen mientras se ve, con su número y su segundo. La imagen es un cuadro del video en ese momento.

No escribís código: devolvés \`panel\` y \`elements\`, una lista de formas de atrás para adelante. El programa las dibuja.

## El lienzo
- Mide 1000 de ancho por el alto que dice \`momento.json\`, desde arriba a la izquierda. Usalo entero, con 40 de margen: un gráfico chico en el medio no se ve en un celular.
- **Grande**: con dos o tres cosas, cada una ocupa casi todo el alto. Un ícono principal mide entre 150 y 260, no 80. El conjunto llena el lienzo de borde a borde (menos el margen).
- \`panel\`: \`dark\` (un recuadro oscuro: lo más legible, casi siempre), \`light\` (blanco) o \`none\` (las formas sueltas sobre el video: solo si son grandes y pocas).

## Las formas
- \`box\`: rectángulo, \`x\` e \`y\` son su esquina de arriba a la izquierda. \`round\`, el radio de las esquinas.
- \`circle\`: \`x\` e \`y\` son el centro.
- \`path\`: un trazo de SVG en \`d\`, con coordenadas del lienzo. Para líneas, curvas, flechas (\`arrow: true\` pone la punta al final), gráficos de línea, tildes.
- \`icon\`: \`x\` e \`y\` son el centro. Hay: ${GRAPHIC_ICONS.join(", ")}.
- \`text\`: una línea. \`y\` es el medio de la letra; \`align\` dice si \`x\` es el comienzo, el medio o el final. \`face\`: \`title\` (la tipografía fuerte) o \`second\`. \`size\` desde 64, nunca menos; lo principal, entre 90 y 220. \`count: true\`: su número sube desde 0.
- Colores: \`accent\` (el de la marca, para lo importante), \`onAccent\` (lo que se lee sobre él), \`white\`, \`ink\` (casi negro), \`soft\` (gris claro, para textos y líneas secundarias, **no para fondos**), \`card\` (gris oscuro: el fondo de las tarjetas sobre un panel \`dark\`), \`good\` (verde), \`bad\` (rojo). \`fill\` o \`stroke\` en null: sin relleno o sin borde.

## El tiempo
- \`enter\`: cuándo entra (\`on\`, el número de una palabra de \`momento.json\`, o null con el gráfico; \`after\`, segundos después) y cómo (\`how\`): \`fade\`, \`pop\` (salta), \`rise\` (sube), \`slide\` (entra de la izquierda), \`grow\` (crece desde su borde izquierdo: barras acostadas), \`growUp\` (crece desde abajo: columnas), \`draw\` (se dibuja el trazo: para \`path\`).
- **Cada cosa entra cuando la nombra.** Ese es el valor de un gráfico: que lo que se ve y lo que se oye digan lo mismo a la vez. Lo que sea el marco o el fondo entra al comienzo: **nunca un recuadro vacío**. Si lo primero se nombra tarde, dejá a la vista desde el comienzo los lugares que se van a llenar (las tarjetas apagadas, el camino en \`soft\`). Todo tiene que estar al menos un segundo a la vista antes de que termine: si lo último se nombra sobre el final, que entre un poco antes. Un lugar que espera va en \`card\`; el \`accent\` pleno, recién cuando se nombra lo importante.
- \`exit\`: cuándo se va; null, con el gráfico. \`moves\`: a dónde va después: \`dx\` y \`dy\` (cuánto se corre desde su lugar), \`scale\` (1 es igual), \`turn\` (grados), \`opacity\`. **Cada uno dice cómo queda respecto de como lo dibujaste, no se suman**: \`dx\` 0, \`dy\` 0, \`turn\` 0, \`scale\` 1 es volver a su lugar, derecho. Para que algo empiece desordenado y se ordene, dibujalo en su lugar final, poné un primer \`moves\` con \`on\` null, \`after\` 0 y \`seconds\` 0.1 que lo desacomode, y otro, en la palabra, que lo deje todo en 0. Usalos para que algo PASE: el papel entra en la carpeta, lo viejo se apaga (\`opacity\` 0.25) cuando aparece lo nuevo, una cosa se convierte en otra.
- \`loop\`: \`pulse\`, \`float\` o \`spin\`, solo si significa algo (algo que carga, que espera). Casi siempre \`none\`.

## Un buen gráfico
- Si \`shows\` pide demasiado, quedate con lo principal: dos o tres cosas grandes se entienden, seis chicas no.
- Muestra UNA idea y se entiende sin sonido en dos segundos. Pensá primero qué relación hay (esto se convierte en aquello, esto contiene aquello, sube, se conecta, se rompe, se ordena) y dibujá ESA relación. Una lista de textos con íconos al lado no es un gráfico.
- Un ejemplo de composición, «tres cosas sueltas terminan en una sola», en 1000×450: tres tarjetas \`card\` de 230×170 a la izquierda, apiladas y apenas giradas, con un ícono blanco de 110 cada una, que entran con su palabra; una flecha \`accent\` de 14 de grosor; a la derecha una tarjeta \`accent\` de 330×370 con un ícono \`onAccent\` de 190 y su palabra abajo en 70; al nombrarla, las tres se corren hacia ella con \`moves\` (\`scale\` 0.3, \`opacity\` 0) y ella late una vez.
- Entre 4 y 14 formas. Grandes, alineadas, con aire parejo entre ellas. Un solo punto fuerte, con \`accent\`.
- Pocas palabras: como mucho tres textos a la vez, de una o dos palabras. Lo demás se cuenta con dibujos. **Solo palabras que se dicen o que escribió el cliente**, y ningún número que no se diga: si no hay cifras, un gráfico de barras o una curva no lleva números, y no finge ser un dato medido.
- Los textos no se tocan entre ellos ni con el borde de su caja: dejá 30 de aire. Un texto que sobre su caja no entra está mal: \`momento.json\` dice cuánto mide de ancho cada palabra con \`size\` 100 (\`wide\`); con otro tamaño es proporcional. **Primero elegí el tamaño de la letra y después hacé la caja a su medida**, nunca al revés.
- Nada de adornos que no explican, ni caras, ni logos de otras marcas.
`;

export const GRAPHIC_PROMPT = "Leé `momento.json`, mirá el cuadro y diseñá el gráfico.";

export const graphicMoment = (input: {
  brief: GraphicBrief;
  seconds: number;
  words: readonly { id: number; word: string; second: number; wide: number }[];
  accent: string | null;
}): string =>
  JSON.stringify(
    {
      shows: input.brief.shows,
      why: input.brief.why,
      seconds: input.seconds,
      canvas: { width: 1000, height: Math.round(1000 * input.brief.ratio) },
      accent: input.accent ?? "#ffc857",
      words: input.words,
    },
    null,
    1,
  );

export const graphicCorrection = (design: GraphicDesign, problems: readonly string[]): string =>
  `\n\nEste es el diseño que hiciste:\n${JSON.stringify(design)}\n\nEl control encontró esto:\n${problems.map((p) => `- ${p}`).join("\n")}\n\nDevolvé el diseño completo con eso corregido.`;

export const graphicLookSchema = z.object({
  /** Whether it goes as it is. */
  good: z.boolean(),
  problems: z.array(z.string().max(300)).max(8),
  /** The whole design, corrected; null if it is good. */
  design: graphicDesignSchema.nullable(),
});

export const graphicLookPrompt = (design: GraphicDesign): string =>
  `Este es tu diseño, y en las imágenes lo ves dibujado en tres momentos (el fondo gris va en lugar del video):\n${JSON.stringify(design)}\n\nMiralo como lo vería alguien en el celular, con ojo de diseñador exigente: ¿se entiende la idea de \`shows\` en dos segundos?, ¿hay textos cortados, pisados, chicos o fuera de su caja?, ¿algo quedó descentrado, desparejo o con un hueco grande?, ¿lo importante es lo que más se ve?, ¿en la última imagen queda vacío más de un tercio del recuadro?, ¿sobra algo que no ayuda a entender?\n- Si está bien, \`good\` en true y \`design\` en null.\n- Si no, \`problems\` con lo que viste y \`design\` con el diseño completo corregido.`;
