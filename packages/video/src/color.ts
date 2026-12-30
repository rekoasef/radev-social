import { z } from "zod";

// The color of the operator's footage (ADR 0043): warmer or colder, more or less vivid, contrast
// and brightness (K1); the greens, blues and reds on their own, and the whites (K2). Applied in the
// composition as an SVG filter over the footage only (never the texts, graphics or logo), so the
// panel's player and the render (both Chrome) show the same.

const amount = z.number().int().min(-100).max(100);
// K2's controls came later: a color saved before them has none (0).
const later = amount.default(0);

export const colorSchema = z.object({
  /** Warmer (+, yellowish) or colder (−, bluish). */
  temperature: amount,
  /** More vivid (+) or duller (−); −100 is black and white. */
  saturation: amount,
  contrast: amount,
  brightness: amount,
  /** Only the greens (grass, plants): more (+) or less (−) intense. */
  greens: later,
  /** Only the blues (sky, water). */
  blues: later,
  /** Only the reds and oranges (skin, wood). */
  reds: later,
  /** Only the brightest, near white: whiter and cleaner (+) or warmer, cream (−). */
  whites: later,
  /** More light (+) or less (−) on what is neither black nor white, which stay where they are. */
  light: later,
});
export type ColorSettings = z.infer<typeof colorSchema>;

export const NATURAL_COLOR: ColorSettings = {
  temperature: 0,
  saturation: 0,
  contrast: 0,
  brightness: 0,
  greens: 0,
  blues: 0,
  reds: 0,
  whites: 0,
  light: 0,
};

const look = (over: Partial<ColorSettings>): ColorSettings => ({ ...NATURAL_COLOR, ...over });

/** Ready looks: a start, then each control can be moved. */
export const COLOR_LOOKS = {
  natural: { label: "Natural", color: NATURAL_COLOR },
  warm: { label: "Cálido", color: look({ temperature: 40, saturation: 10, contrast: 5 }) },
  cold: {
    label: "Frío",
    color: look({ temperature: -35, saturation: -5, contrast: 5, whites: 20 }),
  },
  vivid: {
    label: "Vivo",
    color: look({ temperature: 5, saturation: 25, contrast: 15, greens: 20, blues: 20 }),
  },
  soft: {
    label: "Suave",
    color: look({ temperature: 5, saturation: -25, contrast: -20, brightness: 5 }),
  },
} as const satisfies Record<string, { label: string; color: ColorSettings }>;
export type ColorLook = keyof typeof COLOR_LOOKS;

/** The look these settings are exactly, or null if they were moved by hand. */
export function colorLookOf(color: ColorSettings | null | undefined): ColorLook | null {
  const c = { ...NATURAL_COLOR, ...color };
  const keys = Object.keys(NATURAL_COLOR) as (keyof ColorSettings)[];
  for (const [name, { color: l }] of Object.entries(COLOR_LOOKS)) {
    if (keys.every((k) => l[k] === c[k])) return name as ColorLook;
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
export function colorMatrix(
  color: Pick<ColorSettings, "temperature" | "saturation" | "contrast" | "brightness">,
): number[] {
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
  const [r, g, b] = applyMatrix4(matrix, [rgb[0], rgb[1], rgb[2], 1]);
  return [r, g, b] as [number, number, number];
}

type Rgba = [number, number, number, number];

function applyMatrix4(matrix: readonly number[], [r, g, b, a]: Rgba): Rgba {
  return [0, 1, 2, 3].map((i) => {
    const m = (j: number) => matrix[i * 5 + j] ?? 0;
    const v = m(0) * r + m(1) * g + m(2) * b + m(3) * a + m(4);
    return Math.min(1, Math.max(0, v));
  }) as Rgba;
}

/** The saturation matrix alone (1: no change, 0: grey), for one color's own intensity. */
const saturationMatrix = (s: number) =>
  colorMatrix({
    temperature: 0,
    saturation: Math.round((s - 1) * 100),
    contrast: 0,
    brightness: 0,
  });

/**
 * One color on its own (K2): a mask whose alpha is 1 where the pixel is clearly of that color
 * (its channel wins over the other two, `c − ½·others`, times 4) and fades to 0 where it is not.
 */
const BANDS = {
  greens: [-0.5, 1, -0.5],
  blues: [-0.5, -0.5, 1],
  reds: [1, -0.5, -0.5],
} as const;
const BAND_GAIN = 4;

/** The whites: the brightest pixels, from a luminance of 0.7 (none) to 0.95 (all). */
const WHITE_FROM = 0.7;
const WHITE_SPAN = 0.25;

/** A matrix that writes only the alpha: `weights · rgb + offset`. */
const maskMatrix = (weights: readonly number[], offset: number) => [
  ...[0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  weights[0] ?? 0,
  weights[1] ?? 0,
  weights[2] ?? 0,
  0,
  offset,
];

/**
 * Whiter and cleaner (+: pulled toward pure white, which takes their tint away) or cream (−: a
 * little more red and yellow, less blue).
 */
function whitesMatrix(amount: number): number[] {
  const w = amount / 100;
  const row = (i: number, scale: number, offset: number) => [
    ...[0, 1, 2, 3].map((j) => (i === j ? scale : 0)),
    offset,
  ];
  if (w >= 0) {
    const k = 0.6 * w;
    return [...row(0, 1 - k, k), ...row(1, 1 - k, k), ...row(2, 1 - k, k), ...row(3, 1, 0)];
  }
  const c = -w;
  return [
    ...row(0, 1, 0.03 * c),
    ...row(1, 1, 0.01 * c),
    ...row(2, 1 - 0.14 * c, 0),
    ...row(3, 1, 0),
  ];
}

/** One primitive of the footage's SVG filter: it reads `in` (and `in2`) and writes `result`. */
export type ColorStep =
  | { kind: "matrix"; in: string; values: number[]; result: string }
  /** `in`, kept only where `in2` has alpha (`feComposite operator="in"`). */
  /** Each channel to the power of `exponent` (`feComponentTransfer`). */
  | { kind: "gamma"; in: string; exponent: number; result: string }
  | { kind: "within"; in: string; in2: string; result: string }
  /** `top` over `under` (`feMerge`). */
  | { kind: "over"; under: string; top: string; result: string };

/**
 * How much light: the middle tones go up without washing out the blacks or burning the whites, as
 * `brightness` does (it adds the same to all, and 15 of it is 2%: nobody saw it, 2026-12-30).
 */
export const lightExponent = (light: number) =>
  Math.round((light >= 0 ? 1 / (1 + light / 100) : 1 - light / 100) * 10_000) / 10_000;

/**
 * The footage's filter as a list of steps, in the browser's order: K1's matrix, then each color
 * that was moved (its own intensity, only within its mask) and the whites. The last result is
 * what is seen. Empty when nothing changes.
 */
export function colorFilterSteps(color: ColorSettings): ColorStep[] {
  const c = { ...NATURAL_COLOR, ...color };
  const steps: ColorStep[] = [];
  let last = "SourceGraphic";
  if (c.light !== 0) {
    steps.push({ kind: "gamma", in: last, exponent: lightExponent(c.light), result: "lit" });
    last = "lit";
  }
  if (c.temperature !== 0 || c.saturation !== 0 || c.contrast !== 0 || c.brightness !== 0) {
    steps.push({ kind: "matrix", in: last, values: colorMatrix(c), result: "graded" });
    last = "graded";
  }
  const only = (name: string, values: number[], mask: number[]) => {
    steps.push(
      { kind: "matrix", in: last, values, result: `${name}-changed` },
      { kind: "matrix", in: last, values: mask, result: `${name}-mask` },
      { kind: "within", in: `${name}-changed`, in2: `${name}-mask`, result: `${name}-only` },
      { kind: "over", under: last, top: `${name}-only`, result: name },
    );
    last = name;
  };
  for (const band of ["greens", "blues", "reds"] as const) {
    if (c[band] === 0) continue;
    const weights = BANDS[band].map((w) => w * BAND_GAIN);
    only(band, saturationMatrix(1 + c[band] / 100), maskMatrix(weights, 0));
  }
  if (c.whites !== 0) {
    const weights = LUMA.map((w) => w / WHITE_SPAN);
    only("whites", whitesMatrix(c.whites), maskMatrix(weights, -WHITE_FROM / WHITE_SPAN));
  }
  return steps;
}

/** A pixel through the steps, as the browser does it: how the tests see what the filter does. */
export function applyColorSteps(
  steps: readonly ColorStep[],
  rgb: readonly [number, number, number],
): [number, number, number] {
  // Straight (not premultiplied) colors with their alpha.
  const results = new Map<string, Rgba>([["SourceGraphic", [rgb[0], rgb[1], rgb[2], 1]]]);
  const get = (name: string): Rgba => results.get(name) ?? [0, 0, 0, 0];
  let last = "SourceGraphic";
  for (const step of steps) {
    if (step.kind === "matrix") {
      results.set(step.result, applyMatrix4(step.values, get(step.in)));
    } else if (step.kind === "gamma") {
      const [r, g, b, a] = get(step.in);
      results.set(step.result, [r ** step.exponent, g ** step.exponent, b ** step.exponent, a]);
    } else if (step.kind === "within") {
      const [r, g, b, a] = get(step.in);
      results.set(step.result, [r, g, b, a * get(step.in2)[3]]);
    } else {
      const top = get(step.top);
      const under = get(step.under);
      const a = top[3] + under[3] * (1 - top[3]);
      const mix = (i: number) =>
        a === 0 ? 0 : ((top[i] ?? 0) * top[3] + (under[i] ?? 0) * under[3] * (1 - top[3])) / a;
      results.set(step.result, [mix(0), mix(1), mix(2), a]);
    }
    last = step.result;
  }
  const [r, g, b] = get(last);
  return [r, g, b];
}
