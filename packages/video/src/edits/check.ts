import { z } from "zod";

// El control del plan (ADR 0037): otra pasada de la IA mira los cuadros exactos de cada escena y
// dice si lo que se ve acompaña lo que se dice. No corrige nada: sus dudas se le muestran al
// operador en el escritorio del plan.

export const editCheckAnswerSchema = z.object({
  scenes: z
    .array(
      z.object({
        /** Número de escena (1 = la primera). */
        scene: z.number().int().min(1),
        /** Qué se ve de verdad en los cuadros, escrito antes de leer el relato. */
        seen: z.string().max(240),
        ok: z.boolean(),
        /** Qué falla; vacío si está bien. */
        problem: z.string().max(240),
      }),
    )
    .min(1),
});
export type EditCheckAnswer = z.infer<typeof editCheckAnswerSchema>;

/** El documento `check`: la respuesta más la versión del plan que controló. */
export const editCheckDocSchema = editCheckAnswerSchema.extend({
  planVersion: z.number().int().min(1),
});
export type EditCheckDoc = z.infer<typeof editCheckDocSchema>;

/** Errores de la respuesta del control (vacío = bien): una entrada por escena, ni más ni menos. */
export function checkEditCheckAnswer(answer: EditCheckAnswer, sceneCount: number): string[] {
  const errors: string[] = [];
  const seen = new Set<number>();
  for (const { scene } of answer.scenes) {
    if (scene > sceneCount) errors.push(`El plan no tiene escena ${scene}.`);
    else if (seen.has(scene)) errors.push(`La escena ${scene} está dos veces.`);
    seen.add(scene);
  }
  for (let n = 1; n <= sceneCount; n++) {
    if (!seen.has(n)) errors.push(`Falta la escena ${n}.`);
  }
  return errors;
}

/** Las escenas con dudas, para marcarlas en el plan. */
export const editCheckDoubts = (doc: EditCheckDoc) => doc.scenes.filter((scene) => !scene.ok);
