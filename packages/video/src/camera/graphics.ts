// The graphics the AI designs for a moment (ADR 0053, D5). The cut says when one is needed, where
// and what it has to explain; another request draws it as a list of shapes with their entrances.
// They are data, never code: Zod reads them, `checkGraphic` measures them and `CameraGraphic` draws
// them. Everything is on a canvas 1000 wide, whatever the size it is seen at. No I/O.
import { z } from "zod";
import { EDIT_FPS } from "../edits/framing";
import type { Transcript } from "../transcript";
import { bigWidth } from "./big";
import { type CutPiece, wordFrame } from "./cut";
import { GRAPHIC_ICONS } from "./graphic-icons";
import { letters } from "./letters";
import { numbersIn } from "./numbers";
import { type CameraType, faceWidth, typePair } from "./type";

export const CAMERA_GRAPHICS_MAX = 3;
export const GRAPHIC_CANVAS = 1000;
/** On screen less than this it is not understood; more than this, it is another video (seconds). */
const LEAST = 1.8;
const MOST = 14;

const word = z.number().int().min(0);

/** What the cut decides about a graphic. */
export const graphicBriefSchema = z.object({
  /** The word where it comes in and the last one while it is seen. */
  at: word,
  until: word,
  /** Its center, from 0 to 1 of the frame, and how wide it is, in parts of the frame. */
  x: z.number().min(0).max(1),
  y: z.number().min(0).max(1),
  width: z.number().min(0.3).max(0.92),
  /** How tall it is, in parts of its width. */
  ratio: z.number().min(0.2).max(1.3),
  /** What it has to explain: what is seen and how it changes, for whoever draws it. */
  shows: z.string().trim().min(1).max(600),
  /** For the operator. */
  why: z.string().trim().max(240),
});
export type GraphicBrief = z.infer<typeof graphicBriefSchema>;

export const graphicColorSchema = z.enum([
  "accent",
  "onAccent",
  "white",
  "ink",
  "soft",
  "card",
  "good",
  "bad",
]);
export type GraphicColor = z.infer<typeof graphicColorSchema>;

const x = z.number().min(-200).max(1200);
const y = z.number().min(-200).max(1500);
/** On which word (null: with the graphic) and how many seconds after. */
const moment = { on: word.nullable(), after: z.number().min(0).max(8) };

export const graphicEnterSchema = z.enum([
  "fade",
  "pop",
  "rise",
  "slide",
  "grow",
  "growUp",
  "draw",
]);
const shared = {
  enter: z.object({ ...moment, how: graphicEnterSchema }),
  /** When it leaves; null: with the graphic. */
  exit: z.object(moment).nullable(),
  /** Where it goes after coming in: how far from its place, how big, turned and how visible. */
  moves: z
    .array(
      z.object({
        ...moment,
        seconds: z.number().min(0.1).max(5),
        dx: z.number().min(-1000).max(1000),
        dy: z.number().min(-1000).max(1000),
        scale: z.number().min(0).max(4),
        turn: z.number().min(-720).max(720),
        opacity: z.number().min(0).max(1),
      }),
    )
    .max(3),
  /** What it keeps doing while it is there. */
  loop: z.enum(["none", "pulse", "float", "spin"]),
};
const paint = {
  fill: graphicColorSchema.nullable(),
  stroke: graphicColorSchema.nullable(),
  strokeWidth: z.number().min(0).max(60),
};

export const graphicElementSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("box"),
    /** Its top left corner. */
    x,
    y,
    width: z.number().min(1).max(1200),
    height: z.number().min(1).max(1500),
    round: z.number().min(0).max(400),
    ...paint,
    ...shared,
  }),
  z.object({
    kind: z.literal("circle"),
    x,
    y,
    radius: z.number().min(1).max(700),
    ...paint,
    ...shared,
  }),
  z.object({
    kind: z.literal("path"),
    /** Only the letters and numbers of an SVG path. */
    d: z
      .string()
      .max(1200)
      .regex(/^\s*[Mm][MmLlHhVvCcSsQqTtAaZz0-9eE.,\s+-]*$/),
    /** An arrow head at its end. */
    arrow: z.boolean(),
    ...paint,
    ...shared,
  }),
  z.object({
    kind: z.literal("icon"),
    name: z.enum(GRAPHIC_ICONS),
    x,
    y,
    size: z.number().min(30).max(700),
    color: graphicColorSchema,
    ...shared,
  }),
  z.object({
    kind: z.literal("text"),
    text: z.string().trim().min(1).max(60),
    /** The middle of its line; `align` says which end `x` is. */
    x,
    y,
    size: z.number().min(16).max(420),
    align: z.enum(["start", "middle", "end"]),
    color: graphicColorSchema,
    face: z.enum(["title", "second"]),
    /** Its number goes up from 0 as it comes in. */
    count: z.boolean(),
    ...shared,
  }),
]);
export type GraphicElement = z.infer<typeof graphicElementSchema>;
type TextElement = Extract<GraphicElement, { kind: "text" }>;

export const graphicDesignSchema = z.object({
  /** What is behind it. */
  panel: z.enum(["none", "dark", "light"]),
  /** From the back to the front. */
  elements: z.array(graphicElementSchema).min(1).max(40),
});
export type GraphicDesign = z.infer<typeof graphicDesignSchema>;

/** A graphic in the cut: what was asked for and what was drawn. */
export const cameraGraphicSchema = graphicBriefSchema.extend({
  /** Null: not drawn yet, and so not seen. */
  design: graphicDesignSchema.nullable(),
});
export type CameraGraphic = z.infer<typeof cameraGraphicSchema>;

/** From when to when it is on screen, or null if its word went out. */
export function graphicSpan(
  graphic: Pick<GraphicBrief, "at" | "until">,
  transcript: Transcript,
  pieces: readonly CutPiece[],
): { from: number; frames: number } | null {
  const from = wordFrame(transcript, pieces, graphic.at, "start");
  if (from === null) return null;
  const talk = pieces.reduce((last, p) => Math.max(last, p.from + p.frames), 0);
  const end = wordFrame(transcript, pieces, graphic.until, "end") ?? from;
  const seconds = Math.min(MOST, Math.max(LEAST, (end - from) / EDIT_FPS + 0.35));
  const frames = Math.min(Math.round(seconds * EDIT_FPS), talk - from);
  return frames < EDIT_FPS ? null : { from, frames };
}

/** A moment of an element, in frames from the start of the graphic. */
export type TimedElement = {
  element: GraphicElement;
  start: number;
  end: number | null;
  moves: number[];
};

/** When each element comes in, moves and leaves. */
export function timeElements(
  design: GraphicDesign,
  span: { from: number; frames: number },
  transcript: Transcript,
  pieces: readonly CutPiece[],
): TimedElement[] {
  const frame = ({ on, after }: { on: number | null; after: number }) => {
    const said = on === null ? null : wordFrame(transcript, pieces, on, "start");
    return Math.max(0, (said ?? span.from) - span.from) + Math.round(after * EDIT_FPS);
  };
  return design.elements.map((element) => ({
    element,
    start: frame(element.enter),
    end: element.exit && frame(element.exit),
    moves: element.moves.map(frame),
  }));
}

const SIGNS = {
  accent: "#ffc857",
  good: "#3dd68c",
  bad: "#ff5d5d",
  soft: "#aeb4c0",
  card: "#2b303a",
} as const;
const INK = "#0d0d0d";

/** The colors of a graphic with the brand's one. */
export function graphicColors(accent: string | null): Record<GraphicColor, string> {
  const main = accent ?? SIGNS.accent;
  const onAccent = contrast(main, "#ffffff") >= contrast(main, INK) ? "#ffffff" : INK;
  return { ...SIGNS, accent: main, onAccent, white: "#ffffff", ink: INK };
}

function light(hex: string): number {
  const [r = 0, g = 0, b = 0] = [1, 3, 5].map((i) => {
    const c = Number.parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
const contrast = (a: string, b: string) => {
  const [high = 0, low = 0] = [light(a), light(b)].sort((m, n) => n - m);
  return (high + 0.05) / (low + 0.05);
};

/** How wide a text is, on the canvas. */
export function graphicTextWidth(
  text: string,
  size: number,
  face: "title" | "second",
  type: CameraType,
) {
  const pair = typePair(type);
  return (pair ? faceWidth(text, pair[face]) : bigWidth(text)) * size;
}

type Rect = { left: number; right: number; top: number; bottom: number };

function textBox(element: TextElement, type: CameraType): Rect {
  const width = graphicTextWidth(element.text, element.size, element.face, type);
  const left =
    element.x - (element.align === "start" ? 0 : element.align === "end" ? width : width / 2);
  const half = element.size * 0.42;
  return { left, right: left + width, top: element.y - half, bottom: element.y + half };
}

/** Where an element is once it comes in; null: a path. */
function boxOf(element: GraphicElement, type: CameraType): Rect | null {
  if (element.kind === "path") return null;
  if (element.kind === "text") return textBox(element, type);
  const { x: left, y: top } = element;
  if (element.kind === "box") {
    return { left, right: left + element.width, top, bottom: top + element.height };
  }
  const half = element.kind === "icon" ? element.size / 2 : element.radius;
  return { left: left - half, right: left + half, top: top - half, bottom: top + half };
}

/** The canvas of one 5 cm wide on a phone: smaller letters than this are not read. */
export const GRAPHIC_LETTER = 48;
export const GRAPHIC_ICON = 80;
/** What a label can add of its own to join what was said. */
const JOINS = new Set(["de", "en", "el", "la", "con", "sin", "por", "ia", "vs"]);
/** Texts seen at the same time: more are read, not understood. */
const GRAPHIC_TEXTS = 3;

/**
 * What is wrong with a design (empty: nothing): texts that do not fit, touch each other, are too
 * small, are not seen over what is behind, or say what nobody said; times outside the graphic.
 */
export function checkGraphic(
  design: GraphicDesign,
  input: {
    brief: Pick<GraphicBrief, "at" | "until" | "ratio">;
    /** The words said while it is on screen: their number and their second in it. */
    words: readonly { id: number; second: number }[];
    seconds: number;
    /** All that can be written: what is said and what the client gave. */
    given: string;
    accent: string | null;
    type: CameraType;
  },
): string[] {
  const problems: string[] = [];
  const { type } = input;
  const height = GRAPHIC_CANVAS * input.brief.ratio;
  const colors = graphicColors(input.accent);
  const known = new Set(input.given.split(/[\s/]+/).map(letters));
  const numbers = numbersIn(input.given, true);
  const texts: { element: TextElement; box: Rect }[] = [];
  const seconds = new Map(input.words.map((w) => [w.id, w.second]));
  const second = (m: { on: number | null; after: number }) =>
    (m.on === null ? 0 : (seconds.get(m.on) ?? 0)) + m.after;
  let first = Number.POSITIVE_INFINITY;
  /** What all of it takes up, paths aside: where they go is not measured. */
  const all: Rect = { left: GRAPHIC_CANVAS, right: 0, top: height, bottom: 0 };
  for (const [i, element] of design.elements.entries()) {
    const name = element.kind === "text" ? `El texto «${element.text}»` : `El elemento ${i + 1}`;
    const moments = [element.enter, element.exit, ...element.moves].filter((m) => m !== null);
    if (moments.some((m) => m.on !== null && !seconds.has(m.on))) {
      problems.push(`${name}: \`on\` tiene que ser una palabra de \`momento.json\`, o null.`);
    }
    const enters = second(element.enter);
    first = Math.min(first, enters);
    if (enters > input.seconds - 0.9) {
      problems.push(
        `${name} entra en el segundo ${enters.toFixed(1)} y el gráfico termina en el ${input.seconds.toFixed(1)}: no se llega a ver. Que entre antes, aunque sea en una palabra anterior.`,
      );
    }
    const box = boxOf(element, type);
    if (box && box.right - box.left < GRAPHIC_CANVAS) {
      all.left = Math.min(all.left, box.left);
      all.right = Math.max(all.right, box.right);
      all.top = Math.min(all.top, box.top);
      all.bottom = Math.max(all.bottom, box.bottom);
    }
    if (element.kind === "icon" && element.size < GRAPHIC_ICON) {
      problems.push(
        `${name} (ícono ${element.name}): mide ${element.size}, no se distingue. Desde ${GRAPHIC_ICON}, o sacalo.`,
      );
    }
    if (element.kind === "icon" && box) {
      const back = backOf(design, i, box);
      const under = back && (back === "light" ? "#ffffff" : back === "dark" ? INK : colors[back]);
      if (under && contrast(colors[element.color], under) < 2.4) {
        problems.push(
          `${name} (ícono ${element.name}): ${element.color} casi no se ve sobre lo que tiene atrás.`,
        );
      }
    }
    if (element.kind !== "text" || !box) continue;
    if (
      box.left < 10 ||
      box.right > GRAPHIC_CANVAS - 10 ||
      box.top < 5 ||
      box.bottom > height - 5
    ) {
      problems.push(
        `${name} se sale del lienzo: mide unos ${Math.round(box.right - box.left)} de ancho y va de ${Math.round(box.left)} a ${Math.round(box.right)} (y de ${Math.round(box.top)} a ${Math.round(box.bottom)}, sobre ${Math.round(height)}). Achicalo, movelo o acortalo.`,
      );
    }
    if (element.size < GRAPHIC_LETTER) {
      problems.push(`${name}: letra de ${element.size}, no se lee. Desde ${GRAPHIC_LETTER}.`);
    }
    const strange = element.text
      .split(/[\s/]+/)
      .filter((w) => !/\d/.test(w))
      .find((w) => letters(w).length > 1 && !JOINS.has(letters(w)) && !known.has(letters(w)));
    if (strange) {
      problems.push(
        `${name}: «${strange}» no se dice ni lo escribió el cliente. Usá sus palabras.`,
      );
    }
    const number = [...numbersIn(element.text, false)].find((n) => !numbers.has(n));
    if (number !== undefined) {
      problems.push(`${name}: el número ${number} no se dice ni lo dio el cliente.`);
    }
    const behind = backOf(design, i, box);
    const back =
      behind && (behind === "light" ? "#ffffff" : behind === "dark" ? INK : colors[behind]);
    if (back ? contrast(colors[element.color], back) < 3 : light(colors[element.color]) < 0.18) {
      problems.push(
        `${name}: ${element.color} no se lee sobre ${back ? "lo que tiene atrás" : "el video (sin panel, usá white o un color claro)"}.`,
      );
    }
    const crossed = design.elements.some((shape) => crosses(shape, element, box, type));
    if (crossed) {
      problems.push(
        `${name} queda a medias sobre el borde de una caja (mide unos ${Math.round(box.right - box.left)} de ancho, de ${Math.round(box.left)} a ${Math.round(box.right)}). O entra entero en ella o queda afuera: achicalo, movelo o agrandá la caja.`,
      );
    }
    if (design.elements.some((line) => strikes(line, element, box))) {
      problems.push(`${name} queda tachado por una línea: separalos.`);
    }
    // One that moves or leaves can share its place with another.
    if (element.exit || element.moves.length > 0) continue;
    const over = texts.find(
      ({ box: b }) =>
        box.left < b.right && box.right > b.left && box.top < b.bottom && box.bottom > b.top,
    );
    if (over) problems.push(`${name} se pisa con «${over.element.text}».`);
    texts.push({ element, box });
  }
  if (texts.length > GRAPHIC_TEXTS) {
    problems.push(
      `Hay ${texts.length} textos a la vez: hasta ${GRAPHIC_TEXTS}, y más grandes. Lo demás, con dibujos.`,
    );
  }
  if (first > 0.4) {
    problems.push(
      `El recuadro queda vacío hasta el segundo ${first.toFixed(1)}: algo tiene que entrar con el gráfico (\`on\` null, \`after\` 0).`,
    );
  }
  const [wide, tall] = [(all.right - all.left) / GRAPHIC_CANVAS, (all.bottom - all.top) / height];
  if (all.right > 0 && (wide < 0.72 || tall < 0.55)) {
    problems.push(
      `Las formas usan el ${Math.round(wide * 100)}% del ancho y el ${Math.round(tall * 100)}% del alto: se ven chicas en un celular. Agrandalas hasta llenar el lienzo, con 40 de margen.`,
    );
  }
  return problems;
}

/** Whether a text is half in and half out of a filled shape, both where they were drawn. */
function crosses(shape: GraphicElement, text: TextElement, box: Rect, type: CameraType): boolean {
  if (shape.kind !== "box" && shape.kind !== "circle") return false;
  if (!shape.fill || shape.exit || text.exit) return false;
  if (JSON.stringify(shape.moves) !== JSON.stringify(text.moves)) return false;
  const s = boxOf(shape, type);
  if (!s) return false;
  const touch =
    box.left < s.right && box.right > s.left && box.top < s.bottom && box.bottom > s.top;
  const inside =
    box.left >= s.left && box.right <= s.right && box.top >= s.top && box.bottom <= s.bottom;
  return touch && !inside;
}

/** Whether a straight line goes through a text, both where they were drawn. Curves are not measured. */
function strikes(line: GraphicElement, text: TextElement, box: Rect): boolean {
  if (line.kind !== "path" || !line.stroke || line.exit || text.exit) return false;
  if (line.moves.length > 0 || text.moves.length > 0) return false;
  if (!/^[MLHV\d.,\s+-]*$/.test(line.d)) return false;
  const air = text.size * 0.06;
  let [x, y] = [0, 0];
  for (const [, command, rest = ""] of line.d.matchAll(/([MLHV])([^MLHV]*)/g)) {
    const n = (rest.match(/[+-]?(?:\d+\.?\d*|\.\d+)/g) ?? []).map(Number);
    const step = command === "H" || command === "V" ? 1 : 2;
    for (let i = 0; i + step <= n.length; i += step) {
      const to = {
        x: command === "V" ? x : (n[i] ?? 0),
        y: command === "V" ? (n[i] ?? 0) : command === "H" ? y : (n[i + 1] ?? 0),
      };
      const draws = command !== "M" || i > 0;
      for (let p = 0; draws && p <= 1; p += 0.02) {
        const [px, py] = [x + (to.x - x) * p, y + (to.y - y) * p];
        const inX = px > box.left + air && px < box.right - air;
        if (inX && py > box.top + air && py < box.bottom - air) return true;
      }
      [x, y] = [to.x, to.y];
    }
  }
  return false;
}

/** What a text has behind: the last filled shape under its middle, the panel, or the video. */
function backOf(
  design: GraphicDesign,
  index: number,
  box: Rect,
): GraphicColor | "dark" | "light" | null {
  const cx = (box.left + box.right) / 2;
  const cy = (box.top + box.bottom) / 2;
  for (const e of design.elements.slice(0, index).reverse()) {
    if (e.kind === "box" && e.fill) {
      if (cx >= e.x && cx <= e.x + e.width && cy >= e.y && cy <= e.y + e.height) return e.fill;
    }
    if (e.kind === "circle" && e.fill && Math.hypot(cx - e.x, cy - e.y) <= e.radius) return e.fill;
  }
  return design.panel === "none" ? null : design.panel;
}

/** Puts the moments of a design on other words: `to` says where each one goes (null: the start). */
export function rewordGraphic(
  graphic: CameraGraphic,
  at: number,
  until: number,
  to: (id: number) => number | null,
): CameraGraphic {
  const moved = <T extends { on: number | null }>(m: T): T =>
    m.on === null ? m : { ...m, on: to(m.on) };
  const design = graphic.design && {
    ...graphic.design,
    elements: graphic.design.elements.map((e) => ({
      ...e,
      enter: moved(e.enter),
      exit: e.exit && moved(e.exit),
      moves: e.moves.map(moved),
    })),
  };
  return { ...graphic, at, until, design };
}

/** The new graphics with the drawing of the one before, when the same thing is asked for. */
export function keepDesigns(
  graphics: readonly CameraGraphic[],
  before: readonly CameraGraphic[],
): CameraGraphic[] {
  return graphics.map((graphic) => {
    // The shape is the drawing's: it was made for it (`fitGraphics`).
    const old = before.find((b) => b.design && b.shows === graphic.shows);
    if (!old) return graphic;
    const inside = (id: number) => (id >= graphic.at && id <= graphic.until ? id : null);
    const { design } = rewordGraphic(old, graphic.at, graphic.until, inside);
    return { ...graphic, ratio: old.ratio, design };
  });
}
