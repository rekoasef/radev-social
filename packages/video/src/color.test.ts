import { describe, expect, it } from "vitest";
import {
  applyColorMatrix,
  COLOR_LOOKS,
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
