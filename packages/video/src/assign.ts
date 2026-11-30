// Oficina de Imágenes, segundo paso (ADR 0032): con el guion ya escrito, la IA mira las imágenes
// encontradas y dice cuál va en cada escena y con qué encuadre. El código arma el guion completo.
import { z } from "zod";
import { type Draft, type Script, viewSchema } from "./script";

const sceneImageSchema = z
  .object({
    scene: z.number().int().min(1).describe("Número de escena (1 = la primera)."),
    image: z
      .string()
      .regex(/^i\d{2,3}$/)
      .describe("El id de una imagen candidata (i01, i02…)."),
    from: viewSchema.describe("Encuadre al empezar la escena."),
    to: viewSchema.describe("Encuadre al terminar: el zoom o paneo lento."),
    exact: z.boolean().describe("Ver las reglas de honestidad visual."),
    caption: z.string().min(1).max(70).optional().describe("Qué es la imagen, si no es obvio."),
    whole: z.boolean().optional().describe("true: la foto va entera en el Short."),
  })
  .strict();

export const assignmentSchema = z
  .object({ scenes: z.array(sceneImageSchema).min(10).max(26) })
  .strict();
export type Assignment = z.infer<typeof assignmentSchema>;

/** The script with its images, or what is missing from the assignment. */
export function applyAssignment(
  draft: Draft,
  assignment: Assignment,
): { ok: true; script: Script } | { ok: false; problems: string[] } {
  const byScene = new Map(assignment.scenes.map((a) => [a.scene, a]));
  const missing = draft.scenes.flatMap((_, i) => (byScene.has(i + 1) ? [] : [i + 1]));
  if (missing.length) {
    return {
      ok: false,
      problems: [`scenes › faltan las imágenes de las escenas ${missing.join(", ")}`],
    };
  }
  const scenes = draft.scenes.map((s, i) => {
    const { scene: _, ...image } = byScene.get(i + 1) as Assignment["scenes"][number];
    return { ...s, ...image };
  });
  return { ok: true, script: { ...draft, scenes } };
}
