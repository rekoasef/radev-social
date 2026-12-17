import { describe, expect, it } from "vitest";
import {
  GUIDE_WORK_INFO,
  GUIDE_WORKS,
  guideProblem,
  isGuideWork,
  MAX_GUIDE_CHARS,
  normalizeGuide,
} from "./guides";

describe("the operator's guides (ADR 0041)", () => {
  it("knows each work and says what it is for", () => {
    for (const work of GUIDE_WORKS) {
      expect(isGuideWork(work)).toBe(true);
      expect(GUIDE_WORK_INFO[work].label).not.toBe("");
    }
    expect(isGuideWork("render")).toBe(false);
    expect(isGuideWork(null)).toBe(false);
  });

  it("keeps the text clean, without the header of a pasted skill", () => {
    expect(normalizeGuide("  Cortes rápidos.  \r\n\r\nSin saludos.\n\n")).toBe(
      "Cortes rápidos.\n\nSin saludos.\n",
    );
    const skill = "---\nname: cortes\ndescription: Cómo cortar\n---\n# Cortes\n\nRápidos.\n";
    expect(normalizeGuide(skill)).toBe("# Cortes\n\nRápidos.\n");
    // A line of dashes in the middle is text, not a header.
    expect(normalizeGuide("Uno\n---\nDos")).toBe("Uno\n---\nDos\n");
  });

  it("asks for a title and some text, not too long", () => {
    expect(guideProblem({ title: "Cortes", content: "Rápidos." })).toBeNull();
    expect(guideProblem({ title: "  ", content: "Rápidos." })).toContain("título");
    expect(guideProblem({ title: "x".repeat(81), content: "Rápidos." })).toContain("título");
    expect(guideProblem({ title: "Cortes", content: "---\nname: x\n---\n" })).toContain("vacía");
    expect(guideProblem({ title: "Cortes", content: "a".repeat(MAX_GUIDE_CHARS + 1) })).toContain(
      "más de",
    );
    // Accents count as one character.
    expect(guideProblem({ title: "Cortes", content: "á".repeat(MAX_GUIDE_CHARS) })).toBeNull();
  });
});
