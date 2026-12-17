// «Guion para grabar» (ADR 0044): lo que el operador dice a cámara, escrito por la IA antes de
// grabar. Su forma (Zod), las instrucciones de la IA y lo que el código controla. Sin I/O.
import {
  isRecordingScriptSeconds,
  MAX_SCRIPT_NOTE_CHARS,
  type RecordingScriptSeconds,
  SPOKEN_WORDS_PER_SECOND,
  spokenSeconds,
} from "@radev/core";
import { z } from "zod";
import { figuresIn, NUMBER_WORDS } from "../edits/plan";
import { narrationWords, numbersIn } from "../text";

export const SCRIPT_PART_KINDS = ["hook", "point", "close"] as const;
export type ScriptPartKind = (typeof SCRIPT_PART_KINDS)[number];

/** Lo más largo de una parte: un punto de 90 s entero entra de sobra. */
export const MAX_SCRIPT_PART_CHARS = 900;

const scriptPartSchema = z.object({
  kind: z.enum(SCRIPT_PART_KINDS),
  text: z.string().trim().min(1).max(MAX_SCRIPT_PART_CHARS),
});
export type ScriptPart = z.infer<typeof scriptPartSchema>;

const partsSchema = z.array(scriptPartSchema).min(3).max(7);

/** Lo que contesta la IA. */
export const recordingScriptAnswerSchema = z.object({ parts: partsSchema });

/** El documento `script` de una edición a cámara (una versión por cambio). */
export const recordingScriptDocSchema = z.object({
  seconds: z
    .number()
    .refine((s): s is RecordingScriptSeconds => isRecordingScriptSeconds(s), "largo no válido"),
  parts: partsSchema,
  /** Lo que pidió el operador para esta versión (null: la primera o una escrita a mano). */
  request: z.string().max(MAX_SCRIPT_NOTE_CHARS).nullable(),
});
export type RecordingScriptDoc = z.infer<typeof recordingScriptDocSchema> & {
  seconds: RecordingScriptSeconds;
};

/** El nombre de cada parte en el panel y en el teleprompter. */
export function scriptPartLabels(parts: readonly Pick<ScriptPart, "kind">[]): string[] {
  let point = 0;
  return parts.map((part) =>
    part.kind === "hook" ? "Gancho" : part.kind === "close" ? "Cierre" : `Punto ${++point}`,
  );
}

/** El guion entero, para decirlo de corrido (el teleprompter y el corte). */
export const recordingScriptSpoken = (parts: readonly ScriptPart[]) =>
  parts.map((part) => part.text.trim()).join("\n\n");

/** El guion con el nombre de cada parte, para la IA. */
export function recordingScriptText(parts: readonly ScriptPart[]): string {
  const labels = scriptPartLabels(parts);
  return parts.map((part, i) => `${labels[i]?.toUpperCase()}:\n${part.text.trim()}`).join("\n\n");
}

/** Cuántas palabras entran en un largo, a ritmo de charla. */
export const scriptWordsFor = (seconds: number) => Math.round(seconds * SPOKEN_WORDS_PER_SECOND);

/** Margen del largo: un 25 % para cada lado. */
const LENGTH_MARGIN = 0.25;

const GREETING = /^(hola|holis|buenas|buen d[ií]a|bienvenid|qu[eé] tal|c[oó]mo (est[aá]n|va))/i;

/** Las cifras que son datos: con dígitos, o con letras desde diez («tres cosas» no es un dato). */
function dataFigures(text: string): string[] {
  const words = narrationWords(text)
    .map((word) => NUMBER_WORDS[word])
    .filter((n): n is string => n !== undefined && Number(n) >= 10);
  return [...numbersIn(text), ...words];
}

/**
 * Lo que el código ve mal de un guion y no se puede dejar pasar (vacío = bien), en castellano: el
 * gancho primero, el cierre al final y puntos en el medio; sin saludo; y ninguna cifra que no esté
 * en el pedido o en los datos (regla 9).
 */
export function checkRecordingScript(
  parts: readonly ScriptPart[],
  context: { brief: string; facts: string },
): string[] {
  const problems: string[] = [];
  const kinds = parts.map((part) => part.kind);
  if (kinds[0] !== "hook" || kinds.filter((k) => k === "hook").length !== 1) {
    problems.push("Tiene que haber un solo gancho (`hook`), y va primero.");
  }
  if (kinds.at(-1) !== "close" || kinds.filter((k) => k === "close").length !== 1) {
    problems.push("Tiene que haber un solo cierre (`close`), y va al final.");
  }
  if (!kinds.includes("point")) problems.push("Falta al menos un punto (`point`) en el medio.");

  const first = parts[0]?.text.trim() ?? "";
  if (GREETING.test(first)) {
    problems.push(
      `El gancho arranca con un saludo («${first.split(/\s+/)[0]}»): arrancá con el tema.`,
    );
  }

  const known = new Set(figuresIn(`${context.brief}\n${context.facts}`));
  const invented = [...new Set(dataFigures(recordingScriptSpoken(parts)))].filter(
    (n) => !known.has(n),
  );
  if (invented.length > 0) {
    problems.push(
      `Dice ${invented.map((n) => `«${n}»`).join(", ")}, y no está en el pedido ni en los datos: sacalo o hablá sin ese número.`,
    );
  }
  return problems;
}

/**
 * Si el largo se aleja más de un 25 % de lo pedido, en castellano; null si entra. Se le pide a la
 * IA que lo corrija, pero no frena el guion: el operador lo ve y lo ajusta.
 */
export function scriptLengthProblem(script: {
  seconds: number;
  parts: readonly ScriptPart[];
}): string | null {
  const spoken = recordingScriptSpoken(script.parts);
  const words = spoken.split(/\s+/).filter(Boolean).length;
  const target = scriptWordsFor(script.seconds);
  if (words >= target * (1 - LENGTH_MARGIN) && words <= target * (1 + LENGTH_MARGIN)) return null;
  return `Tiene ${words} palabras (unos ${spokenSeconds(spoken)} s) y para ${script.seconds} s van unas ${target}.`;
}

/** Las instrucciones de la IA (su CLAUDE.md). */
export function recordingScriptRules(input: { seconds: number }): string {
  const words = scriptWordsFor(input.seconds);
  return `# Guion para grabar
Escribís lo que una persona va a decir mirando a cámara en un video corto vertical (TikTok, Reels, Shorts). Lo va a leer en un teleprompter mientras graba. \`pedido.txt\` dice de qué es el video y \`datos.txt\` trae los datos del cliente. Si está \`marca.md\`, es cómo habla la marca: seguilo.

## La forma (\`parts\`)
- Primero un \`hook\`, después de 1 a 5 \`point\` y al final un \`close\`.
- **El gancho** es lo primero que se escucha y decide si la gente sigue: una promesa, un problema, una pregunta o el dato más fuerte. **Sin saludos ni presentaciones** («hola», «bienvenidos», «hoy les voy a contar»): arranca con el tema.
- **Cada punto**, una sola idea, concreta, con un ejemplo si ayuda.
- **El cierre** remata la idea y, si el pedido lo pide o suma, dice qué hacer (escribir, comentar, seguir).

## Cómo se dice
- **Para decir, no para leer:** frases cortas (de 6 a 15 palabras), palabras de todos los días, como se habla. En el tono de \`marca.md\`; si no está, español rioplatense con voseo.
- Nada que no se diga en voz alta: sin viñetas, emojis, hashtags ni acotaciones (nada entre paréntesis ni corchetes).
- **Largo:** unas ${words} palabras en total (entre ${Math.round((words * 85) / 100)} y ${Math.round((words * 115) / 100)}), unos ${input.seconds} segundos a ritmo de charla.

## Los números
- Solo los que están en \`pedido.txt\` o en \`datos.txt\`, escritos con dígitos («2.500», no «dos mil quinientos»). Si falta un dato, no lo inventes: decilo sin número.
`;
}

/** El pedido a la IA: uno nuevo, o un cambio sobre el actual (\`guion-actual.txt\`). */
export function recordingScriptPrompt(input: {
  seconds: number;
  note: string | null;
  hasCurrent: boolean;
}): string {
  if (input.hasCurrent && input.note) {
    return `\`guion-actual.txt\` es el guion actual. Cambialo según este pedido del operador: «${input.note}». Mantené lo que no pide cambiar. Tiene que durar unos ${input.seconds} segundos.`;
  }
  const extra = input.note ? ` El operador pide: «${input.note}».` : "";
  return `Escribí el guion para grabar un video de unos ${input.seconds} segundos.${extra}`;
}

/** Lo que se le vuelve a pedir a la IA si el código encontró problemas. */
export const recordingScriptCorrection = (problems: readonly string[]) =>
  `\n\nTu guion anterior tenía estos problemas. Escribilo de nuevo, corregido:\n${problems.map((p) => `- ${p}`).join("\n")}`;
