// Second look at a plan: does each scene show what its words say? It sees only the frames of the
// exact span of every scene and its texts, never the editor's reasons.
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createClaudeCodeProvider, type TaskImage } from "@radev/ai";
import { z } from "zod";

export type CheckedScene = {
  clip: string;
  from: number;
  seconds: number;
  say: string;
  title: string;
  chips: string[];
};

const verdicts = z.object({
  scenes: z.array(
    z.object({
      n: z.number().int(),
      seen: z.string().max(240),
      ok: z.boolean(),
      problem: z.string().max(240),
    }),
  ),
});

const rules = `# Control de un plan de edición
Otra persona armó un plan. Vos comprobás, escena por escena, que lo que se ve acompañe lo que se dice. Los cuadros de cada escena son todo lo que va a ver el público en ese tramo.
1. Primero escribí en \`seen\` qué se ve de verdad en los cuadros, sin mirar el relato.
2. Después comparalo con \`say\`, \`title\` y \`chips\`.
Marcá \`ok: false\` si:
- el relato o un texto presenta algo como visible ("tenés un quincho", "mirá la pileta", "la parrilla") y en los cuadros no se distingue con claridad;
- el relato nombra una acción (cortar, prender, nadar) y esa acción no llega a verse en el tramo;
- el tramo está movido, tapado o sin nada que mirar.
Está bien nombrar un dato del cliente (cantidad de personas, comodidades) como información, sin señalar la imagen como si lo mostrara.
Ante la duda, \`ok: false\`. En \`problem\` decí qué falla (vacío si está bien). Una entrada por escena.`;

export async function checkPlan(scenes: CheckedScene[], label: string) {
  const images: TaskImage[] = [];
  const dir = `out/check/${label}`;
  mkdirSync(dir, { recursive: true });
  scenes.forEach((scene, i) => {
    const count = Math.max(4, Math.ceil(scene.seconds * 2));
    for (let k = 0; k < count; k++) {
      const at = scene.from + (scene.seconds * (k + 0.5)) / count;
      const out = `${dir}/${i + 1}-${k}.jpg`;
      // What the viewer gets: the centre crop of the vertical video.
      execFileSync("ffmpeg", [
        "-v",
        "error",
        "-y",
        "-ss",
        at.toFixed(2),
        "-i",
        `raw/${scene.clip}.mov`,
        "-frames:v",
        "1",
        "-vf",
        "crop='min(iw,ih*9/16)':ih,scale=360:640",
        "-q:v",
        "4",
        out,
      ]);
      images.push({
        id: `escena ${i + 1}, cuadro ${k + 1}`,
        note: `segundo ${at.toFixed(1)} de la toma`,
        mime: "image/jpeg",
        data: readFileSync(out),
      });
    }
  });
  const texts = scenes.map(({ say, title, chips }, i) => ({ n: i + 1, say, title, chips }));
  const result = await createClaudeCodeProvider().generate({
    task: "video.ideas",
    brandId: "edit-spike",
    prompt:
      "Controlá cada escena de `plan.json` contra sus cuadros. Devolvé solo el objeto que pide el schema.",
    files: { "CLAUDE.md": rules, "plan.json": JSON.stringify(texts, null, 1) },
    images,
    schema: verdicts,
    model: "sonnet",
    effort: "medium",
    maxTurns: 4,
    timeoutMs: 8 * 60_000,
  });
  if (result.usage)
    console.log(`control ${label}: ${images.length} cuadros ${JSON.stringify(result.usage)}`);
  if (!result.ok) throw new Error(JSON.stringify(result.error));
  writeFileSync(`out/check-${label}.json`, JSON.stringify(result.data, null, 1));
  console.log(JSON.stringify(result.data, null, 1));
  return result.data.scenes;
}
