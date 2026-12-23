import { describe, expect, it } from "vitest";
import { ACCENT_GAP, accentMove, cameraAccents, leakAt } from "./accents";

const pieces = [0, 100, 200, 300, 400].map((from) => ({ from, frames: 100 }));
const base = { pieces, covers: [], big: [], strong: [], talk: 500 };

describe("the effects of the energetic style (ADR 0049)", () => {
  it("sweeps between some pieces, not all, one to each side", () => {
    const accents = cameraAccents(base);
    expect(accents.map((a) => [a.kind, a.at])).toEqual([
      ["sweep", 100],
      ["sweep", 300],
    ]);
    expect(accents.map((a) => a.side)).toEqual([-1, 1]);
  });

  it("never puts two close together, and the big word wins", () => {
    const accents = cameraAccents({
      ...base,
      big: [{ from: 110, frames: 40 }],
      strong: [115, 160, 190, 230, 260],
    });
    expect(accents.find((a) => a.at === 110)?.kind).toBe("shake");
    for (const [i, a] of accents.entries()) {
      const next = accents[i + 1];
      if (next) expect(next.at - a.at).toBeGreaterThanOrEqual(ACCENT_GAP);
    }
  });

  it("does not sweep or punch under a take, and lights the way back from it", () => {
    const covers = [{ from: 80, frames: 60, split: false }];
    const accents = cameraAccents({ ...base, covers, strong: [90] });
    expect(accents.some((a) => a.at === 100 || a.at === 90)).toBe(false);
    expect(accents.find((a) => a.at === 140)?.kind).toBe("leak");
    // Not when another take follows, nor in split screen: the person never left.
    const chained = [...covers, { from: 150, frames: 40, split: false }];
    expect(cameraAccents({ ...base, covers: chained }).some((a) => a.at === 140)).toBe(false);
    const split = [{ from: 80, frames: 60, split: true }];
    expect(cameraAccents({ ...base, covers: split }).some((a) => a.kind === "leak")).toBe(false);
  });

  it("leaves the end card alone", () => {
    expect(cameraAccents({ ...base, strong: [495] }).some((a) => a.at === 495)).toBe(false);
  });

  it("never shows an edge of the picture, and ends still", () => {
    for (const kind of ["punch", "shake", "sweep", "leak"] as const) {
      const accents = [{ kind, at: 50, side: 1 as const }];
      for (let frame = 40; frame < 70; frame++) {
        const { x, y, scale, zoom } = accentMove(accents, frame);
        const margin = (scale - 1) / 2 + 1e-9;
        expect(Math.abs(x)).toBeLessThanOrEqual(margin);
        expect(Math.abs(y)).toBeLessThanOrEqual(margin);
        expect(zoom).toBeGreaterThanOrEqual(0);
      }
      expect(accentMove(accents, 70)).toMatchObject({ x: 0, y: 0, scale: 1, zoom: 0, blur: 0 });
    }
  });

  it("has the light strongest at the cut", () => {
    const accents = [{ kind: "leak" as const, at: 50, side: 1 as const }];
    expect(leakAt(accents, 50)?.strength).toBe(1);
    expect(leakAt(accents, 47)?.strength).toBeLessThan(1);
    expect(leakAt(accents, 62)).toBeNull();
  });
});
