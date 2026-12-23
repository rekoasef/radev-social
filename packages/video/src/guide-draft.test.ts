import { describe, expect, it } from "vitest";
import { checkGuideDraft, guideDraftRules, guideDraftSchema, tidyGuideDraft } from "./guide-draft";

describe("a request written as a guide (ADR 0041, P2)", () => {
  it("tells the AI which work the guide is for", () => {
    expect(guideDraftRules("camera")).toContain("**Corte a cámara**");
    expect(guideDraftRules("ideas")).toContain("**Ideas de videos**");
  });

  it("accepts the numbers of the request, in figures or in words", () => {
    const draft = { title: "Tomas cortas", content: "- Ninguna toma de más de 3 segundos." };
    expect(checkGuideDraft(draft, "tomas de tres segundos como mucho")).toEqual([]);
  });

  it("refuses a number the operator did not write", () => {
    const digits = { title: "Tomas cortas", content: "- Ninguna toma de más de 3 segundos." };
    expect(checkGuideDraft(digits, "tomas más cortas")[0]).toContain("«3»");
    const words = { title: "Ritmo", content: "- Cambiá la imagen cada cuatro segundos." };
    expect(checkGuideDraft(words, "más ritmo")).toHaveLength(1);
  });

  it("leaves one rule per line, with its dash and its capital", () => {
    const draft = { title: "saludos.", content: "no saludes\n\n* no cortes\n- Ya está\n" };
    expect(tidyGuideDraft(draft)).toEqual({
      title: "Saludos",
      content: "- No saludes\n- No cortes\n- Ya está",
    });
  });

  it("needs a title and a text", () => {
    expect(guideDraftSchema.safeParse({ title: " ", content: "- Algo." }).success).toBe(false);
    expect(guideDraftSchema.safeParse({ title: "Ritmo", content: "" }).success).toBe(false);
  });
});
