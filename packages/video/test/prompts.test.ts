import { describe, expect, it } from "vitest";
import {
  LONG_SCRIPT_RULES,
  markdownSection,
  OUTLINE_RULES,
  PROMPT_VERSION,
  PUBLICATION_RULES,
  REVIEW_RULES,
  SCRIPT_RULES,
} from "../src";

describe("prompts", () => {
  it("cada oficina con IA tiene sus instrucciones, con backticks y sin restos de plantilla", () => {
    expect(SCRIPT_RULES).toContain("Guionista de documentales");
    expect(SCRIPT_RULES).toContain("`dossier.json`");
    expect(SCRIPT_RULES).not.toContain("\\`");
    expect(REVIEW_RULES).toContain("Verificador de hechos");
    expect(REVIEW_RULES).toContain("`guion.json`");
    expect(PUBLICATION_RULES).toContain("Responsable de publicación");
    expect(PUBLICATION_RULES).toContain("thumbnail");
    expect(PROMPT_VERSION).toBeGreaterThan(0);
  });

  it("el guionista sabe que el video puede salir en los dos formatos", () => {
    expect(SCRIPT_RULES).toMatch(/en vertical, en horizontal o en los dos/);
  });

  it("el guionista largo comparte con el corto lo que se ve, los gráficos y lo demás (ADR 0034)", () => {
    for (const heading of ["Qué se ve", "Gráficos", "Lo demás"]) {
      expect(LONG_SCRIPT_RULES).toContain(`## ${heading}`);
    }
    expect(LONG_SCRIPT_RULES).toContain(markdownSection(SCRIPT_RULES, "Qué se ve"));
    expect(LONG_SCRIPT_RULES).toContain("**al menos 3 en el capítulo**");
    expect(LONG_SCRIPT_RULES).not.toContain("en todo el video**");
    // nothing of the short's forms or its two formats
    expect(LONG_SCRIPT_RULES).not.toMatch(/`form`|dos formatos|~2 minutos/);
    expect(LONG_SCRIPT_RULES).not.toContain("\\`");
    expect(OUTLINE_RULES).toContain("`chapters`");
    expect(OUTLINE_RULES).not.toContain("\\`");
  });

  it("una sección termina donde empieza la siguiente", () => {
    const section = markdownSection(SCRIPT_RULES, "Qué se ve");
    expect(section.startsWith("## Qué se ve")).toBe(true);
    expect(section).not.toContain("## Gráficos");
    expect(() => markdownSection(SCRIPT_RULES, "No existe")).toThrow();
  });
});
