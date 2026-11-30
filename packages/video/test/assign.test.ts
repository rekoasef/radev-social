import { describe, expect, it } from "vitest";
import {
  applyAssignment,
  checkDraft,
  compactDossier,
  type Draft,
  draftSchema,
  scriptSchema,
} from "../src";
import { monaDossier, monaScript } from "./fixtures";

// The script is written before its images (ADR 0032).
const dossierText = compactDossier(monaDossier()).text;

const draft = (): Draft => {
  const script = monaScript();
  return draftSchema.parse({
    title: script.title,
    form: "cronologia",
    question: "¿Cómo salió el cuadro del museo?",
    takeaway: "Salió porque nadie controlaba a quien trabajaba adentro.",
    facts: script.facts,
    scenes: script.scenes.map((s, i) => {
      const {
        image: _,
        from: __,
        to: ___,
        exact: ____,
        caption: _____,
        whole: ______,
        ...text
      } = s;
      return {
        ...text,
        beat: i === 0 ? "gancho" : i === script.scenes.length - 1 ? "cierre" : "hecho",
        shot: { what: "El Louvre en 1911", queries: ["Louvre 1911"] },
      };
    }),
  });
};

const assignment = () => ({
  scenes: monaScript().scenes.map((s, i) => ({
    scene: i + 1,
    image: s.image,
    from: s.from,
    to: s.to,
    exact: true,
  })),
});

describe("the draft", () => {
  it("passes its checks without any image", () => {
    expect(checkDraft(draft(), dossierText)).toEqual([]);
  });

  it("still controls what is said", () => {
    const bad = draft();
    const first = bad.scenes[0];
    if (!first) throw new Error("sin escenas");
    first.narration = "Pasó 987654 veces en un solo día de ese año.";
    first.graphics = [];
    delete first.highlight;
    expect(checkDraft(bad, dossierText).join()).toContain("987654");
  });
});

describe("applyAssignment", () => {
  it("builds a script, keeping what each scene had to show", () => {
    const result = applyAssignment(draft(), assignment());
    if (!result.ok) throw new Error(result.problems.join());
    expect(scriptSchema.safeParse(result.script).success).toBe(true);
    expect(result.script.scenes[0]?.shot?.what).toBe("El Louvre en 1911");
    expect(result.script.scenes[0]).not.toHaveProperty("scene");
  });

  it("names the scenes left without an image", () => {
    const partial = assignment();
    partial.scenes.splice(1, 1);
    const result = applyAssignment(draft(), partial);
    expect(result).toMatchObject({ ok: false });
    if (!result.ok) expect(result.problems[0]).toContain("2");
  });
});
