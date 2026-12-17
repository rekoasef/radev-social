// «Guion para grabar» (ADR 0044): on camera, before recording, the AI writes what the operator
// will say. A new one or a change of the current one, in the brand's voice and following the
// operator's «Guion para grabar» guides; the code checks its shape and its numbers (rule 9) and
// asks once for a correction. One request at a time (edits.script_request): a job of an older one
// does nothing (rule 8).
import type { EditScriptJob } from "@radev/core";
import type { Edit } from "@radev/db";
import {
  checkRecordingScript,
  recordingScriptAnswerSchema,
  recordingScriptCorrection,
  recordingScriptDocSchema,
  recordingScriptPrompt,
  recordingScriptRules,
  recordingScriptText,
  type ScriptPart,
  scriptLengthProblem,
} from "@radev/video";
import type { EditAi } from "../ai";
import type { Logger } from "../logger";
import { aiMessage } from "./plan";

export type WriteScriptDeps = {
  getEdit(id: string): Promise<Edit | null>;
  /** The newest `script` document, unvalidated, or null. */
  currentScript(editId: string): Promise<{ data: unknown } | null>;
  /** How the brand speaks (its CLAUDE.md), or null. */
  brandNotes(brandId: string): Promise<string | null>;
  ai: EditAi;
  /** Saves the new version, or why it failed, only if the request is still this one. */
  finish(
    editId: string,
    at: string,
    outcome:
      | { ok: true; data: Record<string, unknown>; generationRunId: string | null }
      | { ok: false; message: string },
  ): Promise<boolean>;
  log: Logger;
};

export type ScriptOutcome = "written" | "failed" | "skipped";

const AI_TIMEOUT_MS = 5 * 60_000;

export async function writeEditScript(
  deps: WriteScriptDeps,
  job: EditScriptJob,
): Promise<ScriptOutcome> {
  const edit = await deps.getEdit(job.editId);
  const request = edit?.scriptRequest;
  if (edit?.kind !== "camera" || request?.status !== "writing" || request.at !== job.at) {
    return "skipped";
  }
  const fail = async (message: string): Promise<ScriptOutcome> => {
    await deps.finish(edit.id, request.at, { ok: false, message });
    return "failed";
  };

  const current = recordingScriptDocSchema.safeParse((await deps.currentScript(edit.id))?.data);
  const changing = current.success && request.note !== null;
  const notes = edit.brandId ? await deps.brandNotes(edit.brandId) : null;
  const files: Record<string, string> = {
    "CLAUDE.md": recordingScriptRules({ seconds: request.seconds }),
    "pedido.txt": edit.brief,
    "datos.txt": edit.facts.trim() || "(el cliente no cargó datos)",
    ...(notes ? { "marca.md": notes } : {}),
    ...(changing ? { "guion-actual.txt": recordingScriptText(current.data.parts) } : {}),
  };
  const prompt = recordingScriptPrompt({
    seconds: request.seconds,
    note: request.note,
    hasCurrent: changing,
  });
  const ask = (text: string) =>
    deps.ai.run(edit, {
      task: "edit.script",
      guides: "recording",
      prompt: text,
      files,
      schema: recordingScriptAnswerSchema,
      effort: "low",
      maxTurns: 2,
      timeoutMs: AI_TIMEOUT_MS,
    });
  const context = { brief: edit.brief, facts: edit.facts };
  const problemsOf = (parts: ScriptPart[]) => {
    const length = scriptLengthProblem({ seconds: request.seconds, parts });
    return [...checkRecordingScript(parts, context), ...(length ? [length] : [])];
  };

  let answer = await ask(prompt);
  if (!answer.ok) return fail(aiMessage(answer.error, "un guion"));
  const problems = problemsOf(answer.data.parts);
  if (problems.length > 0) {
    deps.log.info("script corrected", { problems });
    await deps.ai.reject(answer.runId, problems);
    answer = await ask(prompt + recordingScriptCorrection(problems));
    if (!answer.ok) return fail(aiMessage(answer.error, "un guion"));
    // A length a bit off is saved anyway: the operator sees it and trims it.
    const left = checkRecordingScript(answer.data.parts, context);
    if (left.length > 0) {
      await deps.ai.reject(answer.runId, left);
      const list = left.slice(0, 3).map((p) => `- ${p}`);
      return fail(`La IA escribió un guion con problemas y no los corrigió:\n${list.join("\n")}`);
    }
  }

  const doc = recordingScriptDocSchema.parse({
    seconds: request.seconds,
    parts: answer.data.parts,
    request: request.note,
  });
  await deps.finish(edit.id, request.at, { ok: true, data: doc, generationRunId: answer.runId });
  deps.log.info("script written", { parts: doc.parts.length, seconds: doc.seconds });
  return "written";
}
