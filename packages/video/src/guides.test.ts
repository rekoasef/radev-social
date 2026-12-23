import { describe, expect, it } from "vitest";
import { guidesSection, withGuides } from "./guides";

describe("the operator's guides in a request (ADR 0041)", () => {
  const cuts = { title: "Cortes", content: "# Ritmo\n\nCortá rápido.\n", brandName: null };
  const parce = { title: "Gancho", content: "Arrancá con el precio.\n", brandName: "Parce" };

  it("adds nothing without guides", () => {
    expect(guidesSection([])).toBe("");
    expect(withGuides("# Reglas\n", [])).toBe("# Reglas\n");
  });

  it("asks to say what could not be done only where the answer has doubts", () => {
    expect(guidesSection([cuts])).not.toContain("doubts");
    expect(guidesSection([cuts], { doubts: true })).toContain("«De tu guía:»");
    expect(withGuides("# Reglas\n", [], { doubts: true })).toBe("# Reglas\n");
  });

  it("goes after the rules, says they win, and puts each guide under its title", () => {
    const text = withGuides("# Reglas\n\nRespondé en JSON.\n", [cuts, parce]);
    expect(text.indexOf("# Reglas")).toBeLessThan(text.indexOf("# Guías del operador"));
    expect(text).toContain("Mandan las instrucciones de arriba");
    expect(text).toContain("nunca inventes uno");
    expect(text).toContain("## Cortes\n\n### Ritmo\n\nCortá rápido.");
    expect(text).toContain("## Gancho (Parce)\n\nArrancá con el precio.");
    expect(text.indexOf("## Cortes")).toBeLessThan(text.indexOf("## Gancho"));
  });
});
