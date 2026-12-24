// The types of an on-camera video's texts (ADR 0047, 0052): eleven pairs, a big title and another type for the
// rest of the phrase, or the brand's own for everything. Which words go in each and how big they are
// is decided here, the same for the panel and the render. No I/O.
import { z } from "zod";
import { BIG_LINE, type BigLayout, bigLayout, bigWidth } from "./big";

export const cameraTypeSchema = z.enum([
  "brand",
  "impact",
  "editorial",
  "handmade",
  "poster",
  "street",
  "elegant",
  "retro",
  "comic",
  "round",
  "slab",
  "wide",
]);
export type CameraType = z.infer<typeof cameraTypeSchema>;

/** How the panel names them. */
export const CAMERA_TYPE_LABELS: Record<CameraType, { name: string; hint: string }> = {
  impact: { name: "Impacto", hint: "Condensada y pesada, con una cursiva fina abajo." },
  editorial: { name: "Editorial", hint: "Con serifa gruesa y una letra chica espaciada." },
  handmade: { name: "A mano", hint: "Ancha y negra, con letra manuscrita." },
  poster: { name: "Afiche", hint: "Alta y angosta, con letra de pincel." },
  street: { name: "Calle", hint: "De marcador, con una condensada abajo." },
  elegant: { name: "Elegante", hint: "Cursiva con serifa y una condensada espaciada." },
  retro: { name: "Retro", hint: "Gorda e inclinada, de los setenta, con una condensada abajo." },
  comic: { name: "Historieta", hint: "De cómic, con letra de lápiz." },
  round: { name: "Amigable", hint: "Redonda y gorda, con cursiva de pincel." },
  slab: { name: "Cartel", hint: "Pesada y con base, como un cartel viejo." },
  wide: { name: "Vanguardia", hint: "Muy ancha y moderna, con una cursiva fina." },
  brand: {
    name: "La de la marca",
    hint: "Una sola letra para todo: la de los títulos de la marca.",
  },
};

/** A type as it is drawn. The widths, measured in Chrome, in parts of what `bigWidth` counts. */
export type TypeFace = {
  family: string;
  weight: number;
  italic?: boolean;
  /** Always in capitals. */
  upper?: boolean;
  width: number;
  /** The width in capitals, for a type that is not always in them. */
  capitals?: number;
  /** From one line to the next, in parts of the letter's size. */
  line: number;
  /** In parts of the letter's size. */
  tracking?: number;
  /** Degrees. */
  tilt?: number;
  /** In the brand's color when it goes under the title. */
  colored?: boolean;
};

export type TypePair = {
  title: TypeFace;
  second: TypeFace;
  /** How big the second is next to the title. */
  scale: number;
  /** The size of the letters in a sign, on a short side of 1080. */
  sign: { title: number; second: number };
};

export const CAMERA_TYPES: Record<Exclude<CameraType, "brand">, TypePair> = {
  impact: {
    title: { family: "Anton", weight: 400, upper: true, width: 0.8, line: 1.12 },
    second: {
      family: "Instrument Serif",
      weight: 400,
      italic: true,
      width: 0.73,
      capitals: 0.79,
      line: 1.05,
    },
    scale: 0.55,
    sign: { title: 74, second: 62 },
  },
  editorial: {
    title: {
      family: "Playfair Display",
      weight: 900,
      width: 0.91,
      capitals: 1.12,
      line: 1.08,
      tracking: -0.02,
    },
    second: {
      family: "Montserrat",
      weight: 600,
      upper: true,
      width: 1.43,
      line: 1.35,
      tracking: 0.16,
    },
    scale: 0.34,
    sign: { title: 66, second: 34 },
  },
  handmade: {
    title: {
      family: "Archivo Black",
      weight: 400,
      upper: true,
      width: 1.15,
      line: 1.02,
      tracking: -0.04,
    },
    second: {
      family: "Caveat",
      weight: 700,
      width: 0.68,
      capitals: 0.86,
      line: 0.95,
      tilt: -4,
      colored: true,
    },
    scale: 1,
    sign: { title: 56, second: 72 },
  },
  poster: {
    title: { family: "League Gothic", weight: 400, upper: true, width: 0.58, line: 0.98 },
    second: {
      family: "Yellowtail",
      weight: 400,
      width: 0.68,
      capitals: 1.02,
      line: 1.05,
      tilt: -5,
      colored: true,
    },
    scale: 0.6,
    sign: { title: 98, second: 72 },
  },
  street: {
    title: {
      family: "Permanent Marker",
      weight: 400,
      upper: true,
      width: 1.12,
      line: 1.08,
      tilt: -3,
    },
    second: {
      family: "Bebas Neue",
      weight: 400,
      upper: true,
      width: 0.76,
      line: 1.05,
      tracking: 0.08,
    },
    scale: 0.7,
    sign: { title: 58, second: 54 },
  },
  elegant: {
    title: {
      family: "DM Serif Display",
      weight: 400,
      italic: true,
      width: 0.82,
      capitals: 0.96,
      line: 1.08,
      tracking: -0.02,
    },
    second: {
      family: "Bebas Neue",
      weight: 400,
      upper: true,
      width: 0.76,
      line: 1.1,
      tracking: 0.08,
    },
    scale: 0.45,
    sign: { title: 74, second: 48 },
  },
  retro: {
    title: { family: "Shrikhand", weight: 400, width: 1.07, line: 1.1, capitals: 1.18 },
    second: {
      family: "Bebas Neue",
      weight: 400,
      width: 0.76,
      line: 1.1,
      upper: true,
      tracking: 0.08,
    },
    scale: 0.5,
    sign: { title: 64, second: 50 },
  },
  comic: {
    title: {
      family: "Bangers",
      weight: 400,
      width: 0.75,
      line: 1.04,
      upper: true,
      tracking: 0.02,
      tilt: -3,
    },
    second: {
      family: "Patrick Hand",
      weight: 400,
      width: 0.7,
      line: 1.05,
      capitals: 0.81,
      colored: true,
    },
    scale: 0.62,
    sign: { title: 80, second: 62 },
  },
  round: {
    title: { family: "Fredoka", weight: 700, width: 0.89, line: 1.04, capitals: 1.05 },
    second: {
      family: "Pacifico",
      weight: 400,
      width: 0.83,
      line: 1.45,
      capitals: 1.34,
      colored: true,
    },
    scale: 0.52,
    sign: { title: 72, second: 50 },
  },
  slab: {
    title: { family: "Alfa Slab One", weight: 400, width: 1.29, line: 1.1, upper: true },
    second: { family: "Oswald", weight: 500, width: 1.1, line: 1.35, upper: true, tracking: 0.14 },
    scale: 0.36,
    sign: { title: 54, second: 38 },
  },
  wide: {
    title: {
      family: "Unbounded",
      weight: 800,
      width: 1.24,
      line: 1.12,
      capitals: 1.42,
      tracking: -0.03,
    },
    second: {
      family: "Instrument Serif",
      weight: 400,
      width: 0.73,
      line: 1.05,
      italic: true,
      capitals: 0.79,
    },
    scale: 0.72,
    sign: { title: 54, second: 60 },
  },
};

/** The pair, or null: the brand's type for everything. */
export const typePair = (type: CameraType): TypePair | null =>
  type === "brand" ? null : CAMERA_TYPES[type];

/** How wide a line is in a type, in parts of the letter's size. */
export function faceWidth(text: string, face: TypeFace): number {
  const capitals = !face.upper && text.length > 1 && text === text.toLocaleUpperCase("es");
  return bigWidth(text) * (capitals ? (face.capitals ?? face.width) : face.width);
}

/** Words that lead to the next one: a line that ends in them reads cut. */
const LEADING = new Set(
  "a al ante con contra cada de del desde e el en entre es ha hasta la las le les lo los me mi mis más muy ni no nos o para pero por que qué se si sin sobre son su sus te tu tus u un una unas uno unos y ya".split(
    " ",
  ),
);
const leads = (word: string) =>
  LEADING.has(word.toLocaleLowerCase("es").replace(/[^\p{L}]/gu, "")) && !/[.,;:!?…]$/.test(word);

/** Words that start a part of the phrase: before them is a good place to cut it. */
const STARTS = /^(que|para|por|con|sin|pero|porque|como|cómo|cuando|si|y|o)$/i;

/** How much of the letters the title takes. */
const TITLE_SHARE = 0.42;

/**
 * The words of a phrase in its two parts, in order; the title is the first one, or the last if
 * `title` says so (behind the person, with the head over its end). Null: too short, all of it title.
 */
export function splitText(
  text: string,
  title: "first" | "last" = "first",
): [string, string] | null {
  const words = text.trim().split(/\s+/);
  let best: { at: number; cost: number } | null = null;
  for (let at = 1; at < words.length; at++) {
    const before = words.slice(0, at);
    const [a, b] = [before.join(" "), words.slice(at).join(" ")];
    // Two words are a title, unless the first only leads to the other («para siempre»).
    if (words.length === 2 && !(title === "last" && leads(a))) continue;
    const big = title === "first" ? a : b;
    const last = before.at(-1) ?? "";
    const cost =
      Math.abs(bigWidth(big) / (bigWidth(a) + bigWidth(b)) - TITLE_SHARE) +
      // Leading words alone before the title are fine; hanging at the end of a line, not.
      (leads(last) && !(title === "last" && before.every(leads)) ? 0.4 : 0) -
      (/[.,;:!?…]$/.test(last) ? 0.3 : STARTS.test(words[at] ?? "") ? 0.15 : 0);
    if (!best || cost < best.cost) best = { at, cost };
  }
  if (!best) return null;
  return [words.slice(0, best.at).join(" "), words.slice(best.at).join(" ")];
}

/**
 * Some words in one line, in two... up to `most`: for each number of lines, the way with the most
 * even ones, so that no word is left alone.
 */
function inLines(text: string, most: number): string[][] {
  const words = text.split(" ");
  const ways = (from: number, lines: number): string[][] => {
    if (lines === 1) return [[words.slice(from).join(" ")]];
    const found: string[][] = [];
    for (let at = from + 1; at <= words.length - lines + 1; at++) {
      const head = words.slice(from, at).join(" ");
      for (const rest of ways(at, lines - 1)) found.push([head, ...rest]);
    }
    return found;
  };
  const uneven = (lines: string[]) =>
    Math.max(...lines.map(bigWidth)) *
    (lines.slice(0, -1).some((line) => leads(line.split(" ").at(-1) ?? "")) ? 1.15 : 1);
  return Array.from({ length: Math.min(most, words.length) }, (_, i) =>
    ways(0, i + 1).reduce((best, way) => (uneven(way) < uneven(best) ? way : best)),
  );
}

export type TypeLine = { text: string; part: "title" | "second"; size: number };
export type TypeBlock = {
  lines: TypeLine[];
  /** The size of the title's letters. */
  size: number;
  width: number;
  height: number;
};

/** The biggest a letter gets, in parts of the short side, for a type as wide as `bigWidth` counts. */
const BIGGEST = 0.27;

/** How much taller some lines of this width get when they are tilted. */
export const tilted = (width: number, face: TypeFace) =>
  width * Math.sin((Math.abs(face.tilt ?? 0) * Math.PI) / 180);

/** How many letters a text has. */
const letters = (text: string) => text.replace(/[^\p{L}\p{N}]/gu, "").length;

/**
 * A phrase as big as it fits in a box, in the two types of a pair. `least`: the letters the title's
 * last line needs if it has several; `cut`: the title and the rest, when the phrase says where; `most`: how many lines each can take.
 */
export function typeBlock(
  text: string,
  pair: TypePair,
  box: { width: number; height: number; short: number },
  title: "first" | "last" | "all" = "first",
  least = 0,
  cut: [string, string] | null = null,
  most: { title: number; second: number } = { title: 2, second: cut ? 3 : 2 },
): TypeBlock {
  const clean = text.trim().replace(/\s+/g, " ");
  const parts = cut ?? (title === "all" ? null : splitText(clean, title));
  const [big, small] = parts ? (title === "first" ? parts : [parts[1], parts[0]]) : [clean, null];
  let best: TypeBlock | null = null;
  for (const titleLines of inLines(big, parts ? most.title : 3)) {
    if (titleLines.length > 1 && letters(titleLines.at(-1) ?? "") < least) continue;
    // «3 / diferencias»: the number goes with what it counts.
    if (titleLines.slice(0, -1).some((line) => /^\d+$/.test(line))) continue;
    for (const secondLines of small ? inLines(small, most.second) : [[]]) {
      const titleWidth = Math.max(...titleLines.map((line) => faceWidth(line, pair.title)));
      const secondWidth =
        Math.max(0, ...secondLines.map((line) => faceWidth(line, pair.second))) * pair.scale;
      const width = Math.max(titleWidth, secondWidth);
      const height =
        titleLines.length * pair.title.line +
        tilted(titleWidth, pair.title) +
        secondLines.length * pair.second.line * pair.scale +
        tilted(secondWidth, pair.second);
      const size = Math.min(
        box.width / width,
        box.height / height,
        (box.short * BIGGEST) / pair.title.width,
      );
      if (best && size <= best.size * 1.05) continue;
      const lines = [
        titleLines.map((line): TypeLine => ({ text: line, part: "title", size })),
        secondLines.map(
          (line): TypeLine => ({ text: line, part: "second", size: size * pair.scale }),
        ),
      ];
      best = {
        lines: (title === "first" ? lines : lines.reverse()).flat(),
        size,
        width: width * size,
        height: height * size,
      };
    }
  }
  return best ?? { lines: [], size: 1, width: 1, height: 1 };
}

/** The letters a line needs to be read with a head in the middle. */
const SEEN_LETTERS = 7;

/** A big text behind the person: the small part first, and the title against the head. */
export function behindBlock(
  text: string,
  type: CameraType,
  frame: { width: number; height: number },
): TypeBlock {
  const pair = typePair(type);
  if (pair) {
    const box = {
      width: frame.width * 0.86,
      height: frame.height * 0.2,
      short: Math.min(frame.width, frame.height),
    };
    // The head covers two or three letters: a short title would not be read.
    const alone = splitText(text, "last")?.[1] ?? "";
    return typeBlock(text, pair, box, letters(alone) < SEEN_LETTERS ? "all" : "last", SEEN_LETTERS);
  }
  const { lines, ...layout }: BigLayout = bigLayout(text, frame);
  return {
    ...layout,
    lines: lines.map((line) => ({ text: line, part: "title", size: layout.size })),
  };
}

/** A big text in the strip beside the person: nobody is cut out there, so it would go over them. */
export function besideBlock(
  text: string,
  type: CameraType,
  side: HookSide,
  frame: { width: number; height: number },
): TypeBlock {
  const pair = typePair(type);
  const width = side.width * frame.width;
  if (pair) {
    const box = { width, height: frame.height * SIDE_HEIGHT, short: frame.height };
    return typeBlock(text, pair, box, "last", 0, null, { title: 3, second: 3 });
  }
  // `bigLayout` leaves its own margins.
  const { lines, ...layout } = bigLayout(text, { width: width / 0.86, height: frame.height * 2 });
  return {
    ...layout,
    lines: lines.map((line) => ({ text: line, part: "title", size: layout.size })),
  };
}

/** From one line to the next in the brand's type, behind the person. */
export const BRAND_LINE = BIG_LINE;

/** What a sign says, in its two parts if it is long enough. */
export function signText(
  label: string,
  type: CameraType,
): { title: string; second: string | null } {
  const parts = typePair(type) && label.trim().split(/\s+/).length >= 4 ? splitText(label) : null;
  return parts ? { title: parts[0], second: parts[1] } : { title: label, second: null };
}

/** Where the text at the start begins when it goes in front, from 0 to 1 down. */
export const HOOK_TOP = 0.09;
/** How much of the frame it can take down: at least, even over the hair, and at the most. */
const HOOK_HEIGHT = { least: 0.17, most: 0.24 };

/** The free strip at the left of a recording that does not fill the frame, in parts of its width. */
export type HookSide = { left: number; width: number };
/** Narrower than this, no phrase can be read in it. */
const SIDE_LEAST = 0.18;
const SIDE_MARGIN = 0.025;

/**
 * A recording that goes whole in the middle of the frame (an upright one in a wide video) leaves
 * room beside it: the text at the start goes there, and not over the face. Null: there is none.
 */
export function hookSide(
  video: { width: number; height: number },
  frame: { width: number; height: number },
): HookSide | null {
  if (video.width <= 0 || video.height <= 0) return null;
  const scale = Math.min(frame.width / video.width, frame.height / video.height);
  const strip = (1 - (video.width * scale) / frame.width) / 2;
  return strip < SIDE_LEAST ? null : { left: SIDE_MARGIN, width: strip - 2 * SIDE_MARGIN };
}

/** How much of the frame's height it can take there. */
const SIDE_HEIGHT = 0.62;
/** From one line to the next in the brand's type, at the start. */
export const HOOK_LINE = 1.02;

/** The letters' size in that strip for the brand's type, whose words wrap on their own. */
export function sideSize(
  text: string,
  side: HookSide,
  frame: { width: number; height: number },
  biggest: number,
): number {
  const words = text.trim().split(/\s+/).map(bigWidth);
  const width = side.width * frame.width;
  const fits = (size: number) => {
    let lines = 1;
    let line = 0;
    for (const word of words) {
      // The gap between words, as `Hook` draws it.
      const next = line === 0 ? word : line + 0.2 + word;
      if (next * size > width && line > 0) {
        lines++;
        line = word;
      } else line = next;
    }
    return lines * HOOK_LINE * size <= frame.height * SIDE_HEIGHT;
  };
  let size = Math.min(biggest, width / Math.max(...words));
  while (size > 20 && !fits(size)) size *= 0.96;
  return size;
}

/** The text at the start in that strip: in more lines, as big as they fit. */
export const sideBlock = (
  text: string,
  pair: TypePair,
  side: HookSide,
  frame: { width: number; height: number },
): TypeBlock =>
  typeBlock(
    text,
    pair,
    {
      width: frame.width * side.width,
      height: frame.height * SIDE_HEIGHT,
      short: Math.min(frame.width, frame.height),
    },
    "first",
    0,
    null,
    { title: 3, second: 4 },
  );

/** The text at the start in front of the person: as big as the room over the head lets it. */
export function hookBlock(
  text: string,
  pair: TypePair,
  room: number | null,
  frame: { width: number; height: number },
): TypeBlock {
  const height = Math.min(HOOK_HEIGHT.most, Math.max(HOOK_HEIGHT.least, (room ?? 1) - HOOK_TOP));
  return typeBlock(text, pair, {
    width: frame.width * 0.87,
    height: frame.height * height,
    short: Math.min(frame.width, frame.height),
  });
}
