import { describe, expect, it } from "vitest";
import {
  applyColorMatrix,
  applyColorSteps,
  COLOR_LOOKS,
  colorFilterSteps,
  colorLookOf,
  colorMatrix,
  colorSchema,
  isNaturalColor,
  NATURAL_COLOR,
} from "./color";

const through = (color: Partial<typeof NATURAL_COLOR>, rgb: [number, number, number]) =>
  applyColorMatrix(colorMatrix({ ...NATURAL_COLOR, ...color }), rgb);

describe("the color of the footage (K1)", () => {
  it("changes nothing when natural", () => {
    for (const rgb of [
      [0, 0, 0],
      [1, 1, 1],
      [0.2, 0.5, 0.8],
    ] as [number, number, number][]) {
      const out = through({}, rgb);
      out.forEach((v, i) => expect(v).toBeCloseTo(rgb[i] ?? 0, 4));
    }
    expect(isNaturalColor(null)).toBe(true);
    expect(isNaturalColor(NATURAL_COLOR)).toBe(true);
    expect(isNaturalColor({ ...NATURAL_COLOR, contrast: 1 })).toBe(false);
  });

  it("warms toward yellow and cools toward blue", () => {
    const [r, , b] = through({ temperature: 50 }, [0.5, 0.5, 0.5]);
    expect(r).toBeGreaterThan(0.5);
    expect(b).toBeLessThan(0.5);
    const [r2, , b2] = through({ temperature: -50 }, [0.5, 0.5, 0.5]);
    expect(r2).toBeLessThan(0.5);
    expect(b2).toBeGreaterThan(0.5);
  });

  it("makes colors more vivid or takes them out, keeping greys", () => {
    const green: [number, number, number] = [0.3, 0.6, 0.3];
    const [r, g] = through({ saturation: 50 }, green);
    expect(g - r).toBeGreaterThan(0.3);
    const grey = through({ saturation: -100 }, green);
    expect(grey[0]).toBeCloseTo(grey[1], 4);
    expect(grey[1]).toBeCloseTo(grey[2], 4);
    through({ saturation: 80 }, [0.4, 0.4, 0.4]).forEach((v) => expect(v).toBeCloseTo(0.4, 4));
  });

  it("spreads or gathers around the middle grey, and lightens", () => {
    expect(through({ contrast: 50 }, [0.8, 0.8, 0.8])[0]).toBeGreaterThan(0.8);
    expect(through({ contrast: 50 }, [0.2, 0.2, 0.2])[0]).toBeLessThan(0.2);
    expect(through({ contrast: 50 }, [0.5, 0.5, 0.5])[0]).toBeCloseTo(0.5, 4);
    expect(through({ brightness: 100 }, [0.5, 0.5, 0.5])[0]).toBeCloseTo(0.65, 4);
    expect(through({ brightness: 100 }, [1, 1, 1])[0]).toBe(1);
  });

  it("knows its ready looks, all valid", () => {
    for (const [look, { color }] of Object.entries(COLOR_LOOKS)) {
      expect(colorSchema.safeParse(color).success).toBe(true);
      expect(colorLookOf(color)).toBe(look);
    }
    expect(colorLookOf({ ...COLOR_LOOKS.warm.color, brightness: 3 })).toBeNull();
    expect(colorSchema.safeParse({ ...NATURAL_COLOR, saturation: 101 }).success).toBe(false);
    expect(colorMatrix(NATURAL_COLOR)).toHaveLength(20);
  });
});

const seen = (color: Partial<typeof NATURAL_COLOR>, rgb: [number, number, number]) =>
  applyColorSteps(colorFilterSteps({ ...NATURAL_COLOR, ...color }), rgb);

describe("one color on its own and the whites (K2)", () => {
  const grass: [number, number, number] = [0.35, 0.6, 0.25];
  const sky: [number, number, number] = [0.45, 0.65, 0.9];
  const skin: [number, number, number] = [0.85, 0.65, 0.55];
  const grey: [number, number, number] = [0.5, 0.5, 0.5];
  const shirt: [number, number, number] = [0.95, 0.93, 0.85];
  const near = (a: readonly number[], b: readonly number[]) =>
    a.forEach((v, i) => expect(v).toBeCloseTo(b[i] ?? 0, 3));
  const vividness = ([r, g, b]: readonly number[]) =>
    Math.max(r ?? 0, g ?? 0, b ?? 0) - Math.min(r ?? 0, g ?? 0, b ?? 0);

  it("draws nothing when nothing moved, and K1 alone is one matrix", () => {
    expect(colorFilterSteps(NATURAL_COLOR)).toEqual([]);
    const k1 = colorFilterSteps({ ...NATURAL_COLOR, temperature: 30 });
    expect(k1.map((s) => s.kind)).toEqual(["matrix"]);
    near(
      seen({ temperature: 30 }, grey),
      applyColorMatrix(colorMatrix({ ...NATURAL_COLOR, temperature: 30 }), grey),
    );
  });

  it("makes the greens greener and leaves the skin, the sky and the greys", () => {
    expect(vividness(seen({ greens: 80 }, grass))).toBeGreaterThan(vividness(grass) + 0.1);
    near(seen({ greens: 80 }, skin), skin);
    near(seen({ greens: 80 }, sky), sky);
    near(seen({ greens: 80 }, grey), grey);
    expect(vividness(seen({ greens: -100 }, grass))).toBeLessThan(0.02);
  });

  it("does the same with the blues and the reds", () => {
    expect(vividness(seen({ blues: 80 }, sky))).toBeGreaterThan(vividness(sky) + 0.1);
    near(seen({ blues: 80 }, grass), grass);
    expect(vividness(seen({ reds: 60 }, skin))).toBeGreaterThan(vividness(skin) + 0.05);
    near(seen({ reds: 60 }, grass), grass);
  });

  it("whitens only what is near white, and creams it the other way", () => {
    const whiter = seen({ whites: 100 }, shirt);
    expect(whiter[2]).toBeGreaterThan(shirt[2] + 0.05);
    expect(whiter[2] - whiter[0]).toBeGreaterThan(shirt[2] - shirt[0]);
    near(seen({ whites: 100 }, grey), grey);
    near(seen({ whites: 100 }, grass), grass);
    const cream = seen({ whites: -100 }, shirt);
    expect(cream[2]).toBeLessThan(shirt[2]);
  });

  it("keeps a color saved before K2 valid, with its colors untouched", () => {
    const old = colorSchema.parse({ temperature: 40, saturation: 10, contrast: 5, brightness: 0 });
    expect(old).toEqual({ ...COLOR_LOOKS.warm.color });
    expect(colorLookOf(old)).toBe("warm");
  });

  it("gives light to the middle tones and leaves black and white where they were", () => {
    const lit = seen({ light: 45 }, [0.4, 0.4, 0.4]);
    expect(lit[0]).toBeGreaterThan(0.5);
    near(seen({ light: 45 }, [0, 0, 0]), [0, 0, 0]);
    near(seen({ light: 45 }, [1, 1, 1]), [1, 1, 1]);
    expect(seen({ light: -45 }, [0.4, 0.4, 0.4])[0]).toBeLessThan(0.3);
  });
});
