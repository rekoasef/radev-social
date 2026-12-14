// C0 of the on-camera videos (ADR 0037): the AI picks what stays from the transcript (ranges of
// words that exist, never new text) and which filler clip covers it; the code checks it, cuts at
// the pauses and puts the video together with ffmpeg. It spends subscription usage, nothing else.
//
//   pnpm cut <grabación> <carpeta de listen.mjs> <carpeta de tomas de apoyo> <salida.mp4>
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { createClaudeCodeProvider, type TaskImage } from "@radev/ai";
import { z } from "zod";

const [take, heardDir, fillerDir, output] = process.argv.slice(2).map((p) => resolve(p));
if (!take || !heardDir || !fillerDir || !output) {
  throw new Error("Uso: pnpm cut <grabación> <carpeta oída> <carpeta de apoyo> <salida.mp4>");
}
const work = `${heardDir}/cut`;
rmSync(work, { recursive: true, force: true });
mkdirSync(work, { recursive: true });

const heardSchema = z.object({
  seconds: z.number(),
  phrases: z.array(
    z.object({
      start: z.number(),
      end: z.number(),
      words: z.array(
        z.object({ id: z.number(), word: z.string(), start: z.number(), end: z.number() }),
      ),
    }),
  ),
});
const heard = heardSchema.parse(JSON.parse(readFileSync(`${heardDir}/phrases.json`, "utf8")));
const spoken = heard.phrases.filter((p) => p.words.length > 0);
const words = spoken.flatMap((p) => p.words);

const ffmpeg = (args: string[]) => execFileSync("ffmpeg", ["-v", "error", "-y", ...args]);
const length = (file: string) =>
  Number(
    execFileSync("ffprobe", [
      ...["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", file],
    ]).toString(),
  );

const images: TaskImage[] = [];
function look(file: string, at: number, id: string, note: string) {
  const out = `${work}/${id}.jpg`;
  const scale = "scale=384:384:force_original_aspect_ratio=decrease";
  ffmpeg(["-ss", at.toFixed(2), "-i", file, "-frames:v", "1", "-vf", scale, "-q:v", "5", out]);
  images.push({ id, note, mime: "image/jpeg", data: readFileSync(out) });
}
for (const [i, p] of spoken.entries()) {
  const at = (p.start + p.end) / 2;
  look(take, at, `habla-${i + 1}`, `grabación, tramo ${i + 1}, segundo ${at.toFixed(1)}`);
}
const filler = readdirSync(fillerDir)
  .filter((f) => /\.(mp4|mov)$/i.test(f))
  .sort()
  .map((name, i) => {
    const file = `${fillerDir}/${name}`;
    const id = `r${i + 1}`;
    const seconds = length(file);
    const step = Math.max(1, seconds / 14);
    for (let at = 0.3; at < seconds - 0.1; at += step) {
      look(file, at, `${id}-${at.toFixed(1)}`, `toma de apoyo ${id}, segundo ${at.toFixed(1)}`);
    }
    const [w = 0, h = 0] = execFileSync("ffprobe", [
      ...["-v", "error", "-show_entries", "stream=width,height", "-of", "csv=p=0"],
      `${work}/${id}-0.3.jpg`,
    ])
      .toString()
      .split(",")
      .map(Number);
    return { id, file, seconds, wide: w > h };
  });

const schema = z.object({
  idea: z.string().max(400),
  pieces: z
    .array(
      z.object({
        /** First and last word that stay, both included. */
        first: z.number().int(),
        last: z.number().int(),
        /** A filler clip over the image while the voice goes on; null: the person is seen. */
        cover: z.object({ clip: z.string(), from: z.number().min(0) }).nullable(),
        why: z.string().max(200),
      }),
    )
    .min(2)
    .max(30),
  hook: z.string().max(50),
  /** Where the person's face is in the recording (0 to 1), to zoom in on it. */
  face: z.object({ x: z.number().min(0).max(1), y: z.number().min(0).max(1) }),
  removed: z.array(z.string().max(200)).max(12),
  doubts: z.array(z.string().max(200)).max(6),
});
type Plan = z.infer<typeof schema>;

const rules = `# Editor de videos a cámara
Una persona grabó un video hablando a cámara, con errores, repeticiones y pausas. Elegís qué queda para un video vertical corto. \`transcripcion.txt\` trae cada tramo de habla (entre pausas) con sus palabras numeradas.
- \`pieces\`: los pedazos que quedan, en el orden del video. Cada uno va de la palabra \`first\` a la \`last\` (incluidas), dentro de UN SOLO tramo. No escribís ni corregís lo que dice: solo elegís.
- Sacá saludos de prueba, charla de antes de empezar, arranques fallidos y frases a medias. Si una frase se dijo más de una vez, dejá UNA sola: la más completa y fluida. No repitas ninguna idea.
- Lo que queda, leído de corrido, tiene que ser un discurso completo y con sentido. Revisalo palabra por palabra antes de responder: que no falte el arranque de una enumeración ni quede una palabra colgada.
- La transcripción es automática y puede tener una palabra mal oída; si algo suena raro, dejalo y anotalo en \`doubts\`.
- \`cover\`: una toma de apoyo que tapa la imagen mientras la voz sigue. Usala cuando muestra lo que se está diciendo (mirá sus cuadros); si no, null. El arranque y el cierre van con la persona a la vista, y cerca de la mitad del video también. Tampoco la tapes cuando muestra algo con las manos. \`from\`: desde qué segundo de la toma; tiene que alcanzar para toda la frase.
- \`hook\`: texto grande del comienzo, hasta 6 palabras, sacado de lo que dice. Sin números ni datos que no estén en lo que dice.
- \`face\`: el centro de la cara en la grabación (x e y de 0 a 1), según los cuadros «habla».
- \`idea\`, \`why\`, \`removed\` y \`doubts\` se los lee el operador: claros, en español rioplatense y sin tecnicismos.`;

const transcript = spoken
  .map(
    (p, i) =>
      `Tramo ${i + 1} [${p.start.toFixed(1)}-${p.end.toFixed(1)} s]: ${p.words.map((w) => `${w.id}:${w.word}`).join(" ")}`,
  )
  .join("\n");

const phraseOf = (id: number) => spoken.find((p) => p.words.some((w) => w.id === id));

/** When a piece plays: whole pauses at the ends of a stretch, the gap between words inside it. */
function span(piece: Plan["pieces"][number]) {
  const phrase = phraseOf(piece.first);
  const a = words.find((w) => w.id === piece.first);
  const b = words.find((w) => w.id === piece.last);
  if (!phrase || !a || !b) throw new Error("piece without words");
  const isFirst = phrase.words[0]?.id === a.id;
  const isLast = phrase.words.at(-1)?.id === b.id;
  return {
    start: Math.max(0, isFirst ? phrase.start - 0.08 : a.start + 0.02),
    end: Math.min(heard.seconds, isLast ? phrase.end + 0.12 : b.end + 0.06),
  };
}

function check(plan: Plan): string[] {
  const errors: string[] = [];
  const used = new Set<number>();
  plan.pieces.forEach((piece, i) => {
    const at = `Pedazo ${i + 1}`;
    const phrase = phraseOf(piece.first);
    if (!phrase || piece.last < piece.first || phrase !== phraseOf(piece.last)) {
      errors.push(`${at}: las palabras ${piece.first} a ${piece.last} no están en un mismo tramo.`);
      return;
    }
    for (let id = piece.first; id <= piece.last; id++) {
      if (used.has(id)) errors.push(`${at}: la palabra ${id} ya está en otro pedazo.`);
      used.add(id);
    }
    if (!piece.cover) return;
    const { start, end } = span(piece);
    const clip = filler.find((f) => f.id === piece.cover?.clip);
    if (!clip) errors.push(`${at}: no existe la toma de apoyo «${piece.cover.clip}».`);
    else if (piece.cover.from + (end - start) > clip.seconds) {
      errors.push(`${at}: «${clip.id}» dura ${clip.seconds.toFixed(1)} s y no alcanza.`);
    }
  });
  return errors;
}

const provider = createClaudeCodeProvider();
async function ask(correction = ""): Promise<Plan> {
  const result = await provider.generate({
    task: "video.ideas",
    brandId: "camera-spike",
    prompt: `Mirá los cuadros, leé \`transcripcion.txt\` y elegí qué queda. Devolvé solo el objeto que pide el schema.${correction}`,
    files: {
      "CLAUDE.md": rules,
      "transcripcion.txt": transcript,
      "tomas.json": JSON.stringify(filler.map(({ id, seconds }) => ({ id, seconds }))),
    },
    images,
    schema,
    model: "sonnet",
    effort: "medium",
    maxTurns: 4,
    timeoutMs: 8 * 60_000,
  });
  if (result.usage) console.log(`${images.length} cuadros ${JSON.stringify(result.usage)}`);
  if (!result.ok) throw new Error(JSON.stringify(result.error));
  return result.data;
}

const saved = `${heardDir}/plan.json`;
let plan = existsSync(saved) ? schema.parse(JSON.parse(readFileSync(saved, "utf8"))) : await ask();
const problems = check(plan);
if (problems.length > 0) {
  console.log("corregir:", problems);
  plan = await ask(
    `\n\nTu respuesta anterior:\n${JSON.stringify(plan)}\nTiene estos problemas, corregilos:\n- ${problems.join("\n- ")}`,
  );
  const left = check(plan);
  if (left.length > 0) throw new Error(left.join("\n"));
}
writeFileSync(saved, JSON.stringify(plan, null, 1));

// --- The video: every piece on its own (30 fps, 1080x1920), then joined and captioned.
const FPS = 30;
const captions: { text: string; from: number; to: number }[] = [];
let total = 0;
let closer = false;
const files = plan.pieces.map((piece, i) => {
  const { start, end } = span(piece);
  const frames = Math.round((end - start) * FPS);
  const seconds = frames / FPS;
  const file = `${work}/p${String(i).padStart(2, "0")}.mkv`;
  const clip = filler.find((f) => f.id === piece.cover?.clip);
  // Two sizes in turns hide the jump between cuts of the same take.
  const zoom = closer ? 1.75 : 1.4;
  if (!clip) closer = !closer;
  const person = [
    "scale=1080:1920:force_original_aspect_ratio=increase:flags=lanczos,crop=1080:1920",
    `scale=${Math.round((1080 * zoom) / 2) * 2}:-2:flags=lanczos`,
    `crop=1080:1920:'min(max(iw*${plan.face.x}-540,0),iw-1080)':'min(max(ih*${plan.face.y}-700,0),ih-1920)'`,
  ].join(",");
  // A horizontal clip goes whole over its own blurred copy: the crop to vertical lost the people.
  const fill = "scale=1080:1920:force_original_aspect_ratio=increase:flags=lanczos,crop=1080:1920";
  const cover = clip?.wide
    ? `split[a][b];[a]${fill},boxblur=30:2,eq=brightness=-0.12[back];[b]scale=1500:-2:flags=lanczos,crop=1080:ih[front];[back][front]overlay=0:(H-h)/2`
    : fill;
  const picture = clip
    ? ["-ss", String(piece.cover?.from ?? 0), "-i", clip.file]
    : ["-ss", start.toFixed(3), "-i", take];
  ffmpeg([
    ...picture,
    ...["-ss", start.toFixed(3), "-i", take, "-map", "0:v", "-map", "1:a"],
    ...["-vf", `fps=${FPS},${clip ? cover : person},setsar=1,format=yuv420p`],
    // A breath of fade on each side: no clicks at the cuts.
    ...[
      "-af",
      `aresample=48000,afade=t=in:d=0.02,afade=t=out:st=${(seconds - 0.03).toFixed(3)}:d=0.03`,
    ],
    ...["-frames:v", String(frames), "-t", seconds.toFixed(4)],
    ...["-c:v", "libx264", "-preset", "fast", "-crf", "16", "-c:a", "pcm_s16le", file],
  ]);
  const said = words.filter((w) => w.id >= piece.first && w.id <= piece.last);
  for (let k = 0; k < said.length; k += 3) {
    const group = said.slice(k, k + 3);
    const ends = said[k + 3]?.start ?? end;
    group.forEach((w, g) => {
      const next = group[g + 1]?.start ?? ends;
      const text = group.map((x, h) =>
        h === g ? `{\\c&H2A5BFF&}${x.word}{\\c&HFFFFFF&}` : x.word,
      );
      captions.push({
        text: text.join(" "),
        from: total + Math.max(0, (g === 0 && k === 0 ? start : w.start) - start),
        to: total + Math.min(seconds, next - start),
      });
    });
  }
  total += seconds;
  return file;
});

const stamp = (s: number) => {
  const cs = Math.round(s * 100);
  const two = (v: number) => String(Math.floor(v)).padStart(2, "0");
  return `0:${two(cs / 6000)}:${two((cs % 6000) / 100)}.${two(cs % 100)}`;
};
const line = (style: string, from: number, to: number, text: string) =>
  `Dialogue: 0,${stamp(from)},${stamp(to)},${style},,0,0,0,,${text}`;
writeFileSync(
  `${work}/text.ass`,
  `[Script Info]
PlayResX: 1080
PlayResY: 1920
WrapStyle: 0

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, OutlineColour, BackColour, Bold, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV
Style: Said,Segoe UI Black,84,&H00FFFFFF,&H00101010,&H64000000,0,1,7,2,2,90,90,560
Style: Hook,Segoe UI Black,92,&H00FFFFFF,&H00101010,&H64000000,0,1,8,2,8,90,90,250

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
${line("Hook", 0, 2.6, plan.hook)}
${captions.map((c) => line("Said", c.from, c.to, c.text)).join("\n")}
`,
);
writeFileSync(`${work}/list.txt`, files.map((f) => `file '${f}'`).join("\n"));
const fonts = process.env.FONTS_DIR ?? "/mnt/c/Windows/Fonts";
ffmpeg([
  ...["-f", "concat", "-safe", "0", "-i", `${work}/list.txt`],
  ...["-vf", `ass=${work}/text.ass:fontsdir=${fonts}`, "-af", "loudnorm=I=-14:TP=-1.5:LRA=11"],
  ...["-c:v", "libx264", "-preset", "medium", "-crf", "20", "-pix_fmt", "yuv420p"],
  ...["-c:a", "aac", "-b:a", "192k", "-ar", "48000", "-movflags", "+faststart", output],
]);

console.log(`\n${plan.idea}\nGancho: ${plan.hook}\n`);
let t = 0;
for (const piece of plan.pieces) {
  const { start, end } = span(piece);
  const said = words.filter((w) => w.id >= piece.first && w.id <= piece.last);
  const where = piece.cover ? `${piece.cover.clip}@${piece.cover.from}` : "persona";
  console.log(
    `${t.toFixed(1).padStart(5)}  ${where.padEnd(9)} ${said.map((w) => w.word).join(" ")}`,
  );
  t += end - start;
}
console.log(`\nSacó: ${plan.removed.join(" · ")}\nDudas: ${plan.doubts.join(" · ") || "ninguna"}`);
console.log(`${heard.seconds.toFixed(0)} s de grabación → ${length(output).toFixed(1)} s`);
