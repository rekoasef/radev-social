// Can `claude -p` plan the edit on its own? It gets frames of every clip and the operator's
// explanation, never plan.json. It spends subscription usage, no ElevenLabs: pnpm ai-plan
import { execFileSync } from "node:child_process";
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createClaudeCodeProvider, type TaskImage } from "@radev/ai";
import { z } from "zod";
import { checkPlan } from "./check";

const brief = `Es un Airbnb en Ramallo. Tiene 2 piezas y es para 4 personas. Tiene pileta, parrilla, quincho y gimnasio: es completo.
Quiero un video para publicitar la casa y el lugar, con voz de publicidad. Es solo una prueba, no se va a publicar.`;

const probe = (file: string, entries: string) =>
  execFileSync("ffprobe", [
    "-v",
    "error",
    "-select_streams",
    "v:0",
    "-show_entries",
    entries,
    "-of",
    "csv=p=0",
    file,
  ])
    .toString()
    .trim();

const images: TaskImage[] = [];
const clips = readdirSync("raw")
  .sort()
  .map((name) => {
    const id = name.replace(/\..*$/, "");
    const file = `raw/${name}`;
    const seconds = Number(probe(file, "format=duration"));
    // ffmpeg applies the rotation: measure a decoded frame, not the stored size.
    const dir = `out/frames/${id}`;
    rmSync(dir, { recursive: true, force: true });
    mkdirSync(dir, { recursive: true });
    // Short clips are where things happen: look at them twice a second.
    const step = seconds <= 20 ? 0.5 : Math.ceil(seconds / 24);
    for (let at = 0.2; at < seconds; at += step) {
      const out = `${dir}/${at.toFixed(1)}.jpg`;
      execFileSync("ffmpeg", [
        "-v",
        "error",
        "-y",
        "-ss",
        String(at),
        "-i",
        file,
        "-frames:v",
        "1",
        "-vf",
        "scale=384:384:force_original_aspect_ratio=decrease",
        "-q:v",
        "5",
        out,
      ]);
      images.push({
        id: `${id}@${at.toFixed(1)}`,
        note: `toma ${id}, segundo ${at.toFixed(1)}`,
        mime: "image/jpeg",
        data: readFileSync(out),
      });
    }
    const [w = 0, h = 0] = execFileSync("ffprobe", [
      "-v",
      "error",
      "-select_streams",
      "v:0",
      "-show_entries",
      "frame=width,height",
      "-read_intervals",
      "%+#1",
      "-of",
      "csv=p=0",
      `${dir}/0.2.jpg`,
    ])
      .toString()
      .split(",")
      .map(Number);
    return {
      id,
      seconds: Number(seconds.toFixed(1)),
      orientation: w >= h ? "horizontal" : "vertical",
      framesEvery: step,
    };
  });

const schema = z.object({
  idea: z.string().max(400),
  scenes: z
    .array(
      z.object({
        clip: z.enum(clips.map((c) => c.id) as [string, ...string[]]),
        from: z.number().min(0),
        seconds: z.number().min(1).max(8),
        say: z.string().max(140),
        title: z.string().max(50),
        chips: z.array(z.string().max(24)).max(4),
        keepSound: z.boolean(),
        why: z.string().max(200),
      }),
    )
    .min(4)
    .max(12),
  missing: z.array(z.string().max(200)).max(8),
  discarded: z.array(z.string().max(200)).max(8),
  questions: z.array(z.string().max(200)).max(5),
});

const rules = `# Editor de videos cortos
Sos editor de avisos verticales (9:16) para redes. Recibís cuadros de las tomas que grabó el cliente y su explicación. Todavía no editás: proponés el plan para que lo apruebe.
- Mirá los cuadros y elegí qué toma va en cada escena, desde qué segundo (\`from\`) y cuánto dura. \`from + seconds\` no puede pasar la duración de la toma (\`tomas.json\`).
- Las tomas horizontales se recortan al centro: elegí momentos donde lo importante quede en el medio.
- Descartá lo movido, repetido, vacío o feo.
- Voz en español rioplatense con voseo, frases cortas, tono de publicidad. El total del video: 20 a 35 segundos, y el relato de cada escena tiene que entrar en su duración (unas 2,5 palabras por segundo).
- La primera escena es el gancho: una pregunta o una frase que frene el dedo, nunca un saludo ni "bienvenidos". Usá la toma más linda. La última invita a actuar.
- \`title\`: texto grande que ve el público, solo en el gancho y en el cierre (vacío en el resto). \`chips\`: datos cortos del cliente que aparecen en pantalla ("2 habitaciones", "Pileta"); vacío si la escena no da un dato. Nunca etiquetas internas como "intro" o "aérea".
- Antes de decir que una toma muestra algo, comprobá que se distinga en sus cuadros. Si no se distingue, nombralo como dato ("además hay quincho"), nunca como lo que se está viendo.
- Si la voz nombra una acción, el tramo elegido tiene que incluir el instante en que pasa.
- Solo datos que dio el cliente. Nunca inventes precios, medidas, distancias, contactos ni comodidades.
- Nunca presentes una imagen como algo que no es. Lo que el cliente nombra y no se ve en ninguna toma va en \`missing\`.
- \`keepSound\`: true cuando vale la pena el sonido original de la toma.
- \`idea\`, \`why\`, \`missing\`, \`discarded\` y \`questions\` se los lee el cliente: claros y sin tecnicismos.`;

const provider = createClaudeCodeProvider();
async function propose(correction?: string) {
  const result = await provider.generate({
    task: "video.ideas",
    brandId: "edit-spike",
    prompt: `Mirá los cuadros y proponé el plan de edición según \`pedido.txt\` y \`tomas.json\`. Devolvé solo el objeto que pide el schema.${correction ?? ""}`,
    files: {
      "CLAUDE.md": rules,
      "pedido.txt": brief,
      "tomas.json": JSON.stringify(clips, null, 1),
    },
    images,
    schema,
    model: "sonnet",
    effort: "medium",
    maxTurns: 4,
    timeoutMs: 8 * 60_000,
  });
  if (result.usage) console.log(`plan: ${images.length} cuadros ${JSON.stringify(result.usage)}`);
  if (!result.ok) throw new Error(JSON.stringify(result.error));
  console.log(JSON.stringify(result.data, null, 1));
  return result.data;
}

let plan = await propose();
let verdict = await checkPlan(plan.scenes, "v2");
const failed = verdict.filter((v) => !v.ok);
if (failed.length > 0) {
  plan = await propose(
    `\n\nTu plan anterior:\n${JSON.stringify(plan.scenes)}\n\nUn control encontró esto. Corregí esas escenas y dejá las demás:\n${failed.map((v) => `- Escena ${v.n}: se ve "${v.seen}". ${v.problem}`).join("\n")}`,
  );
  verdict = await checkPlan(plan.scenes, "v3");
}
writeFileSync("out/ai-plan.json", JSON.stringify(plan, null, 1));
const outside = plan.scenes.filter(
  (s) => s.from + s.seconds > (clips.find((c) => c.id === s.clip)?.seconds ?? 0),
);
console.log(
  `Escenas fuera de la toma: ${outside.length} · observadas al final: ${verdict.filter((v) => !v.ok).length}`,
);
