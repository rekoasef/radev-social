import { describe, expect, it } from "vitest";
import {
  checkRecordingScript,
  recordingScriptDocSchema,
  recordingScriptPrompt,
  recordingScriptRules,
  recordingScriptText,
  type ScriptPart,
  scriptLengthProblem,
  scriptPartLabels,
  scriptWordsFor,
} from "./script";

const words = (n: number, word = "tela") => Array.from({ length: n }, () => word).join(" ");
const script = (parts: ScriptPart[], seconds = 30) => ({ seconds, parts });
// 30 s: about 75 words (these are 80).
const good = (): ScriptPart[] => [
  { kind: "hook", text: `El error que arruina tus remeras. ${words(15)}` },
  { kind: "point", text: words(25) },
  { kind: "point", text: words(20) },
  { kind: "close", text: `Escribinos y te asesoramos. ${words(10)}` },
];
const context = {
  brief: "Remeras estampadas para equipos",
  facts: "Desde $12.500 la unidad, 15 días",
};

describe("checkRecordingScript", () => {
  it("accepts a script with hook, points and close of the right length", () => {
    expect(checkRecordingScript(good(), context)).toEqual([]);
  });

  it("wants one hook first, one close last and a point in the middle", () => {
    const [hook, a, , close] = good() as [ScriptPart, ScriptPart, ScriptPart, ScriptPart];
    const problems = checkRecordingScript([a, hook, { ...close, kind: "point" }], context).join(
      " ",
    );
    expect(problems).toMatch(/un solo gancho/);
    expect(problems).toMatch(/un solo cierre/);
    const noPoint = checkRecordingScript(
      [
        { ...hook, text: words(37) },
        { ...close, text: words(38) },
      ],
      context,
    );
    expect(noPoint.join(" ")).toMatch(/Falta al menos un punto/);
  });

  it("refuses a greeting at the start", () => {
    const parts = good();
    parts[0] = { kind: "hook", text: `Hola, ¿cómo están? ${words(15)}` };
    expect(checkRecordingScript(parts, context).join(" ")).toMatch(/saludo \(«Hola,»\)/);
  });

  it("measures the length against what was asked, with a margin, apart", () => {
    expect(scriptLengthProblem(script(good(), 30))).toBeNull();
    expect(scriptLengthProblem(script(good(), 60))).toMatch(
      /Tiene 80 palabras .* para 60 s van unas 150/,
    );
    expect(checkRecordingScript(good(), context)).toEqual([]);
    expect(scriptWordsFor(90)).toBe(225);
  });

  it("refuses numbers that are not in the request or the data (rule 9)", () => {
    const parts = good();
    parts[1] = { kind: "point", text: `Cuestan 12.500 y llegan en 15 días. ${words(18)}` };
    expect(checkRecordingScript(parts, context)).toEqual([]);
    parts[2] = { kind: "point", text: `El 80 % lo hace mal, y son veinte mil pesos. ${words(10)}` };
    const problems = checkRecordingScript(parts, context).join(" ");
    expect(problems).toMatch(/«80», «20», «1000»/);
  });

  it("lets small counts through: «tres cosas» is not a data", () => {
    const parts = good();
    parts[1] = { kind: "point", text: `Hay tres cosas y dos errores. ${words(20)}` };
    expect(checkRecordingScript(parts, context)).toEqual([]);
  });
});

describe("the script document and the AI", () => {
  it("only takes the lengths the operator can pick", () => {
    const doc = { seconds: 45, parts: good(), request: null };
    expect(recordingScriptDocSchema.safeParse(doc).success).toBe(true);
    expect(recordingScriptDocSchema.safeParse({ ...doc, seconds: 40 }).success).toBe(false);
    expect(recordingScriptDocSchema.safeParse({ ...doc, parts: good().slice(0, 2) }).success).toBe(
      false,
    );
  });

  it("names the parts and writes them for the AI", () => {
    expect(scriptPartLabels(good())).toEqual(["Gancho", "Punto 1", "Punto 2", "Cierre"]);
    expect(recordingScriptText(good())).toMatch(/^GANCHO:\nEl error[\s\S]*\n\nPUNTO 2:\n/);
  });

  it("asks for a new one or for a change of the current one", () => {
    expect(recordingScriptPrompt({ seconds: 45, note: null, hasCurrent: false })).toMatch(
      /unos 45 segundos\.$/,
    );
    expect(recordingScriptPrompt({ seconds: 30, note: "Más corto", hasCurrent: true })).toMatch(
      /guion-actual\.txt[\s\S]*«Más corto»/,
    );
    expect(recordingScriptRules({ seconds: 60 })).toMatch(
      /unas 150 palabras en total \(entre 128 y 173\)/,
    );
  });
});
