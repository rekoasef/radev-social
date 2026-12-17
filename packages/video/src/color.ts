import { z } from "zod";

// The color of the operator's footage (K1): warmer or colder, more or less vivid, contrast and
// brightness. Applied in the composition as one SVG color matrix over the footage only (never the
// texts, graphics or logo), so the panel's player and the render (both Chrome) show the same.

const amount = z.number().int().min(-100).max(100);

export const colorSchema = z.object({
  /** Warmer (+, yellowish) or colder (−, bluish). */
  temperature: amount,
  /** More vivid (+) or duller (−); −100 is black and white. */
  saturation: amount,
  contrast: amount,
  brightness: amount,
});
export type ColorSettings = z.infer<typeof colorSchema>;

export const NATURAL_COLOR: ColorSettings = {
  temperature: 0,
  saturation: 0,
  contrast: 0,
  brightness: 0,
};

/** Ready looks: a start, then each control can be moved. */
export const COLOR_LOOKS = {
  natural: { label: "Natural", color: NATURAL_COLOR },
  warm: { label: "Cálido", color: { temperature: 40, saturation: 10, contrast: 5, brightness: 0 } },
  cold: { label: "Frío", color: { temperature: -35, saturation: -5, contrast: 5, brightness: 0 } },
  vivid: { label: "Vivo", color: { temperature: 5, saturation: 35, contrast: 15, brightness: 0 } },
  soft: {
    label: "Suave",
    color: { temperature: 5, saturation: -25, contrast: -20, brightness: 5 },
  },
} as const satisfies Record<string, { label: string; color: ColorSettings }>;
export type ColorLook = keyof typeof COLOR_LOOKS;

/** The look these settings are exactly, or null if they were moved by hand. */
export function colorLookOf(color: ColorSettings | null | undefined): ColorLook | null {
  const c = color ?? NATURAL_COLOR;
  for (const [look, { color: l }] of Object.entries(COLOR_LOOKS)) {
    if (
      l.temperature === c.temperature &&
      l.saturation === c.saturation &&
      l.contrast === c.contrast &&
      l.brightness === c.brightness
    ) {
      return look as ColorLook;
    }
  }
  return null;
}

/** Whether these settings change nothing (no filter is drawn). */
export const isNaturalColor = (color: ColorSettings | null | undefined) =>
  colorLookOf(color) === "natural";

/** Three rows (red, green, blue) of `[r, g, b, offset]`: each channel out of the three in. */
type Affine = [number, number, number, number][];

const identity = (): Affine => [
  [1, 0, 0, 0],
  [0, 1, 0, 0],
  [0, 0, 1, 0],
];

/** `outer` after `inner`. */
function compose(outer: Affine, inner: Affine): Affine {
  return outer.map((row) => {
    const [a = 0, b = 0, c = 0, d = 0] = row;
    const col = (j: number) =>
      a * (inner[0]?.[j] ?? 0) + b * (inner[1]?.[j] ?? 0) + c * (inner[2]?.[j] ?? 0);
    return [col(0), col(1), col(2), col(3) + d];
  }) as Affine;
}

/** Luminance weights (Rec. 709): what is kept when the color is taken out. */
const LUMA = [0.2126, 0.7152, 0.0722] as const;

/**
 * The color matrix of these settings, as `feColorMatrix` takes it (4 × 5, values from 0 to 1),
 * in this order: temperature, saturation, brightness, contrast.
 */
export function colorMatrix(color: ColorSettings): number[] {
  const t = color.temperature / 100;
  const warm: Affine = [
    [1 + 0.14 * t, 0, 0, 0],
    [0, 1 + 0.03 * t, 0, 0],
    [0, 0, 1 - 0.14 * t, 0],
  ];
  const s = 1 + color.saturation / 100;
  const vivid: Affine = [0, 1, 2].map((i) =>
    [0, 1, 2].map((j) => (1 - s) * (LUMA[j] ?? 0) + (i === j ? s : 0)).concat(0),
  ) as Affine;
  const b = 0.15 * (color.brightness / 100);
  const bright: Affine = identity().map((row) => [row[0], row[1], row[2], b]) as Affine;
  const k = 1 + 0.5 * (color.contrast / 100);
  const contrast: Affine = [
    [k, 0, 0, 0.5 * (1 - k)],
    [0, k, 0, 0.5 * (1 - k)],
    [0, 0, k, 0.5 * (1 - k)],
  ];
  const all = compose(contrast, compose(bright, compose(vivid, warm)));
  const round = (n: number) => Math.round(n * 10_000) / 10_000;
  return [...all.flatMap((row) => [row[0], row[1], row[2], 0, row[3]]), 0, 0, 0, 1, 0].map(round);
}

/** A pixel (values from 0 to 1) through a matrix of `colorMatrix`, clamped as the browser does. */
export function applyColorMatrix(
  matrix: readonly number[],
  rgb: readonly [number, number, number],
) {
  const out = [0, 1, 2].map((i) => {
    const m = (j: number) => matrix[i * 5 + j] ?? 0;
    const v = m(0) * rgb[0] + m(1) * rgb[1] + m(2) * rgb[2] + m(4);
    return Math.min(1, Math.max(0, v));
  });
  return out as [number, number, number];
}
