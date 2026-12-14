// C0 of the on-camera videos (ADR 0037): the AI first writes down what every filler clip shows,
// second by second, and then edits: what stays of the talk, which moment goes over which words,
// the signs, the strong words and the music's entrances. Subscription usage, nothing else.
//
//   pnpm plan <grabación> <carpeta de listen.mjs> <carpeta de tomas de apoyo> [--note "<qué cambiar>"]
//
// Both answers are kept in the folder (catalog.json, plan.json): delete one to ask for it again.
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { createClaudeCodeProvider, type TaskImage } from "@radev/ai";
import type { z } from "zod";
import { ffmpeg, fillerClips } from "./src/media";
import {
  type Catalog,
  catalogSchema,
  checkGraphics,
  checkPlan,
  type Graphics,
  graphicsSchema,
  type Plan,
  planSchema,
  readHeard,
} from "./src/plan";

const argv = process.argv.slice(2);
const noteAt = argv.indexOf("--note");
const note = noteAt === -1 ? null : (argv.splice(noteAt, 2)[1] ?? null);
const [take, folder, fillerDir] = argv.map((p) => resolve(p));
if (!take || !folder || !fillerDir) {
  throw new Error("Uso: pnpm plan <grabación> <carpeta oída> <carpeta de apoyo>");
}
const heard = readHeard(folder);
const clips = fillerClips(fillerDir);
const frames = `${folder}/frames`;
rmSync(frames, { recursive: true, force: true });
mkdirSync(frames, { recursive: true });

function look(file: string, at: number, id: string, note: string, extra = ""): TaskImage {
  const out = `${frames}/${id}.jpg`;
  const scale = `scale=420:420:force_original_aspect_ratio=decrease${extra}`;
  ffmpeg(["-ss", at.toFixed(2), "-i", file, "-frames:v", "1", "-vf", scale, "-q:v", "5", out]);
  return { id, note, mime: "image/jpeg", data: readFileSync(out) };
}

const provider = createClaudeCodeProvider();
async function ask<T>(
  schema: z.ZodType<T>,
  prompt: string,
  files: Record<string, string>,
  images: TaskImage[],
): Promise<T> {
  const result = await provider.generate({
    task: "video.ideas",
    brandId: "camera-spike",
    prompt: `${prompt} Devolvé solo el objeto que pide el schema.`,
    files,
    images,
    schema,
    model: "sonnet",
    effort: "medium",
    maxTurns: 4,
    timeoutMs: 8 * 60_000,
  });
  if (result.usage) {
    const { costUsd, durationMs } = result.usage;
    console.log(
      `${images.length} cuadros, ${Math.round((durationMs ?? 0) / 1000)} s, USD ${costUsd}`,
    );
  }
  if (!result.ok) throw new Error(JSON.stringify(result.error));
  return result.data;
}
const read = <T,>(name: string, schema: z.ZodType<T>): T | null =>
  existsSync(`${folder}/${name}`)
    ? schema.parse(JSON.parse(readFileSync(`${folder}/${name}`, "utf8")))
    : null;
const save = (name: string, data: unknown) =>
  writeFileSync(`${folder}/${name}`, JSON.stringify(data, null, 1));

let catalog: Catalog | null = read("catalog.json", catalogSchema);
if (!catalog) {
  const images = clips.flatMap((clip) => {
    const step = Math.max(0.8, clip.seconds / 26);
    const shots: TaskImage[] = [];
    for (let at = 0.2; at < clip.seconds - 0.1; at += step) {
      const name = `${clip.id}-${at.toFixed(1)}`;
      shots.push(look(clip.file, at, name, `toma ${clip.id}, segundo ${at.toFixed(1)}`));
    }
    return shots;
  });
  const rules = `# Catálogo de tomas
Recibís cuadros de tomas cortas, con su segundo. Anotá en \`moments\` qué se ve en cada parte de cada toma, para que después un editor encuentre la imagen justa para cada palabra.
- Partí cada toma cada vez que cambia lo que se ve o lo que se hace (de 1 a 6 segundos por momento). Cubrí la toma entera.
- \`shows\`: solo lo que se distingue, con el objeto, el material y la acción. No adivines.
- \`goesWith\`: palabras que alguien diría mientras se ve eso, en español rioplatense: el material, la acción, el oficio («tela», «cortar», «pintura», «teñir», «logo»). Solo si la imagen las sostiene.
- \`steady\`: false si está movida o desenfocada.
- \`focus\`: dónde está lo importante del cuadro; \`sides\` si son dos cosas, una a cada lado.`;
  catalog = await ask(
    catalogSchema,
    "Mirá los cuadros y armá el catálogo de las tomas de `tomas.json`.",
    {
      "CLAUDE.md": rules,
      "tomas.json": JSON.stringify(clips.map(({ id, seconds }) => ({ id, seconds }))),
    },
    images,
  );
  save("catalog.json", catalog);
}
console.log(
  catalog.moments
    .map(
      (m, i) =>
        `${i} ${m.clip} ${m.from}-${m.to} ${m.steady ? "" : "(movida) "}${m.shows} [${m.goesWith.join(", ")}] ${m.focus}`,
    )
    .join("\n"),
);

const rules = `# Editor de videos a cámara
Una persona grabó un video hablando a cámara, con errores, repeticiones y pausas. Armás un video vertical corto, con ritmo. \`transcripcion.txt\` trae cada tramo de habla (entre pausas) con sus palabras numeradas y el segundo en que empieza cada una; \`catalogo.json\`, lo que muestra cada momento de las tomas de apoyo.

## Qué queda (\`pieces\`)
- Cada pedazo va de la palabra \`first\` a la \`last\` (incluidas), dentro de UN SOLO tramo. No escribís ni corregís lo que dice: elegís.
- Sacá charla de antes de empezar («estamos grabando», «hola, hola»), aunque suene bien: el video arranca en la primera frase del tema. Sacá también los arranques fallidos y frases a medias. Si algo se dijo más de una vez, dejá UNA sola: la más completa y fluida.
- Leído de corrido tiene que ser un discurso completo. Revisalo palabra por palabra.

## Qué se ve (\`covers\`)
- Una toma de apoyo va sobre LAS PALABRAS que ilustra, no sobre la frase entera: en «se corta, se cose y se plancha» van tres tomas, una por acción. \`first\` y \`last\` son esas palabras; una toma puede seguir sobre el principio de la frase siguiente.
- **Tiene que ser lógica.** Para cada palabra o acción buscá en el catálogo: 1) el momento que muestra exactamente eso (\`link: same\`); 2) si no hay, el que muestra un material o un paso del mismo proceso (\`link: related\`): «se tiñe» con la pintura, «costuras» con la prenda terminada en la mano. Si no hay ninguna de las dos, se queda la persona. Nunca una toma que muestre OTRA cosa de las que nombra.
- Si la frase cuenta un resultado («el logo va estampado»), elegí el momento donde el resultado se ve, o primero la acción y después el resultado.
- No uses el mismo momento dos veces. Evitá las movidas si hay otra. Cada toma dura entre 0,8 y 3 segundos (fijate en los segundos de las palabras).
- El arranque y el cierre van con la persona a la vista. Tampoco la tapes cuando muestra algo con las manos (mirá los cuadros «habla»).

## Textos
- \`hook\`: texto grande del comienzo, hasta 6 palabras, sacado de lo que dice.
- \`signs\`: si enumera («primero», «segundo»), un cartel corto por CADA punto, el primero incluido, en la palabra donde empieza: «1. Lo que dice». Si no enumera, vacío.
- \`strong\`: la palabra con más peso de cada frase (sustantivo o verbo, nunca un artículo), como mucho una por frase.
- \`spelling\`: TODAS las palabras que quedan, como se escriben en español rioplatense: voseo con tilde («comprás», «tirás», «ponés»), mayúscula al empezar cada oración y la puntuación pegada a la palabra. Nunca otra palabra.

## Música
- \`beatAt\`: la palabra donde entra el ritmo, después del gancho, al empezar una idea nueva.
- \`silence\`: una pregunta o remate corto que pega más sin música; null si no hay.

## Lo demás
- \`face\`: el centro de la cara, leyendo las líneas del cuadro «grilla»: cada línea es un décimo del ancho o del alto.
- \`doubts\`: palabras que suenan mal oídas (decí cuál sería) y lo que falte: si anuncia tres cosas y cuenta dos, avisalo.
- \`idea\`, \`why\`, \`removed\` y \`doubts\` se los lee el operador: claros, en rioplatense y sin tecnicismos.`;

const transcript = heard.spoken
  .map(
    (p, i) =>
      `Tramo ${i + 1} [${p.start.toFixed(1)}-${p.end.toFixed(1)} s]: ${p.words.map((w) => `${w.id}:${w.word}@${w.start.toFixed(1)}`).join(" ")}`,
  )
  .join("\n");

let plan: Plan | null = read("plan.json", planSchema);
const before = note ? plan : null;
if (!plan || before) {
  const images = heard.spoken.map((p, i) => {
    const at = (p.start + p.end) / 2;
    return look(take, at, `habla-${i + 1}`, `tramo ${i + 1}, segundo ${at.toFixed(1)}`);
  });
  const longest = [...heard.spoken].sort((a, b) => b.words.length - a.words.length)[0];
  if (longest) {
    const grid = ",drawgrid=w=iw/10:h=ih/10:t=1:c=yellow";
    images.push(look(take, longest.start + 1, "grilla", "cuadro con líneas cada décimo", grid));
  }
  const files = {
    "CLAUDE.md": rules,
    "transcripcion.txt": transcript,
    "catalogo.json": JSON.stringify(
      catalog.moments.map((m, i) => ({ moment: i, ...m })),
      null,
      1,
    ),
  };
  const prompt = before
    ? `Este es el video que armaste:\n${JSON.stringify(before)}\n\nEl operador pide: «${note}»\nHacé ese cambio y dejá igual el resto.`
    : "Leé `transcripcion.txt` y `catalogo.json`, mirá los cuadros y armá el video.";
  plan = await ask(planSchema, prompt, files, images);
  const problems = checkPlan(plan, heard, catalog);
  if (problems.length > 0) {
    console.log("corregir:", problems);
    plan = await ask(
      planSchema,
      `${prompt}\n\nTu respuesta anterior:\n${JSON.stringify(plan)}\nCorregí estos problemas y dejá igual el resto:\n- ${problems.join("\n- ")}\n`,
      files,
      images,
    );
    const left = checkPlan(plan, heard, catalog);
    save("draft.json", plan);
    if (left.length > 0) throw new Error(left.join("\n"));
  }
  save("plan.json", plan);
}

const graphicsRules = `# Gráficos animados
Un video vertical corto de una persona hablando ya está cortado. Elegís qué gráficos animados lo ayudan a entenderse. \`palabras.txt\` trae cada frase con sus palabras numeradas y la toma de apoyo que la tapa, si hay.
- \`steps\`: si cuenta cómo se hace algo o de qué está hecho, nombrando acciones o partes una atrás de la otra (aunque sea en varias frases y sin decir «primero»): «se amasa, se hornea, la salsa, el queso» son cuatro pasos. Una lista se va marcando a medida que los nombra. \`at\`: la palabra que lo nombra, en orden. \`text\`: un sustantivo de una palabra, sin repetir («Masa», «Horno», «Salsa», «Queso»). Poné todos los que nombra, sin saltear ninguno (las acciones seguidas sobre lo mismo van en un solo paso); entre 3 y 6. Si no hay, null.
- \`compare\`: si pone dos cosas frente a frente mostrándolas («esta y esta otra», «antes y ahora»), una tarjeta con la foto de cada una. \`text\` puede ser tal cual lo que dice («Este», «Este otro»): no hace falta que las describa. No digas cuál es mejor ni de quién es si no lo dice. \`versus\`: la palabra que dice que son distintas, siempre después de nombrar las dos; null si no está. Si no compara, null.
- \`mark\`: un círculo a mano sobre algo que SE VE en la toma que tapa esa palabra y que conviene señalar (un logo, una terminación). Solo si vale la pena; si no, null.
- \`closing\`: la frase que queda con la marca al final, hasta 6 palabras, sacada de lo que dice: la que resume por qué elegir la marca, casi siempre del remate. Con mayúscula y sin punto. Nada que no diga: ni usuario, ni web, ni oferta.
- Poco y justo: si todo se mueve, nada se destaca.
- \`why\` se lo lee el operador: claro, en rioplatense.`;

let graphics: Graphics | null = read("graphics.json", graphicsSchema);
if (!graphics) {
  const chosen = plan;
  const marks = catalog;
  const right = new Map(chosen.spelling.map((s) => [s.id, s.word]));
  const said = chosen.pieces.map((p) => {
    const line = heard.words
      .filter((w) => w.id >= p.first && w.id <= p.last)
      .map((w) => `${w.id}:${right.get(w.id) ?? w.word}`);
    const over = chosen.covers
      .filter((c) => c.first <= p.last && c.last >= p.first)
      .map((c) => `[${c.first}-${c.last}: ${marks.moments[c.moment]?.shows}]`);
    return [...line, ...over].join(" ");
  });
  const files = { "CLAUDE.md": graphicsRules, "palabras.txt": said.join("\n") };
  const prompt = "Leé `palabras.txt` y elegí los gráficos.";
  graphics = await ask(graphicsSchema, prompt, files, []);
  const problems = checkGraphics(graphics, chosen);
  if (problems.length > 0) {
    console.log("corregir:", problems);
    const before = `\n\nTu respuesta anterior:\n${JSON.stringify(graphics)}\nCorregí:\n- ${problems.join("\n- ")}`;
    graphics = await ask(graphicsSchema, prompt + before, files, []);
    const left = checkGraphics(graphics, chosen);
    if (left.length > 0) throw new Error(left.join("\n"));
  }
  save("graphics.json", graphics);
}
console.log("\nGráficos:", JSON.stringify(graphics, null, 1));

const spelled = new Map(plan.spelling.map((s) => [s.id, s.word]));
const text = (first: number, last: number) =>
  heard.words
    .filter((w) => w.id >= first && w.id <= last)
    .map((w) => spelled.get(w.id) ?? w.word)
    .join(" ");
console.log(`\n${plan.idea}\nGancho: ${plan.hook}\n`);
for (const p of plan.pieces) console.log(`${p.first}-${p.last}  ${text(p.first, p.last)}`);
console.log("\nTomas de apoyo:");
for (const c of plan.covers) {
  const m = catalog.moments[c.moment];
  console.log(`«${text(c.first, c.last)}» → ${m?.clip}@${c.from} (${c.link}) ${m?.shows}`);
}
console.log("\nFuertes:", plan.strong.map((id) => text(id, id)).join(", "));
console.log("Carteles:", plan.signs.map((s) => `${s.text}@${text(s.at, s.at)}`).join(" · "));
const { beatAt, silence } = plan.music;
console.log(
  `Ritmo desde «${text(beatAt, beatAt)}» (${beatAt}); silencio: ${silence ? text(silence.first, silence.last) : "no"}`,
);
console.log("Cara:", plan.face, "\nDudas:", plan.doubts.join(" · "));
