import { describe, expect, it } from "vitest";
import type { Transcript } from "../transcript";
import { cutPieces } from "./cut";
import { setGraphicText, setWordsKept } from "./edit";
import {
  type CameraGraphic,
  checkGraphic,
  type GraphicDesign,
  type GraphicElement,
  graphicElementSchema,
  graphicSpan,
  keepDesigns,
  timeElements,
} from "./graphics";
import { type CameraPlanDoc, checkCameraGraphics, withoutBadParts } from "./plan";
import { fitGraphics } from "./props";
import { moveItem, stretchItem } from "./timeline";

/** Twenty words, half a second each. */
const said = {
  seconds: 12,
  phrases: [
    {
      start: 0,
      end: 10,
      words: Array.from({ length: 20 }, (_, id) => ({
        id,
        word: ["todos", "tus", "gastos", "en", "un", "lugar"][id % 6],
        start: id / 2,
        end: id / 2 + 0.5,
      })),
    },
  ],
} as Transcript;

const still: Pick<GraphicElement, "enter" | "exit" | "moves" | "loop"> = {
  enter: { on: null, after: 0, how: "pop" },
  exit: null,
  moves: [],
  loop: "none",
};
const text = (over: Partial<Extract<GraphicElement, { kind: "text" }>> = {}): GraphicElement => ({
  kind: "text",
  text: "Gastos",
  x: 500,
  y: 250,
  size: 100,
  align: "middle",
  color: "white",
  face: "title",
  count: false,
  ...still,
  ...over,
});
const design = (...elements: GraphicElement[]): GraphicDesign => ({ panel: "dark", elements });
const full = (...elements: GraphicElement[]) => design(frame(), ...elements);
const graphic = (over: Partial<CameraGraphic> = {}): CameraGraphic => ({
  at: 4,
  until: 10,
  x: 0.5,
  y: 0.2,
  width: 0.86,
  ratio: 0.5,
  shows: "Gastos que se juntan.",
  why: "",
  design: design(text()),
  ...over,
});
const plan = (over: Partial<CameraPlanDoc> = {}) =>
  ({
    pieces: [{ first: 0, last: 19, why: "" }],
    covers: [],
    spelling: [],
    ...over,
  }) as unknown as CameraPlanDoc;

/** What fills the canvas, so that only what is being looked at is wrong. */
const frame = (): GraphicElement => ({
  kind: "box",
  x: 40,
  y: 40,
  width: 920,
  height: 420,
  round: 20,
  fill: "card",
  stroke: null,
  strokeWidth: 0,
  ...still,
});
const check = (d: GraphicDesign, given = "todos tus gastos en un lugar") =>
  checkGraphic(d, {
    brief: { at: 4, until: 10, ratio: 0.5 },
    words: [4, 5, 6, 7, 8, 9, 10].map((id) => ({ id, second: (id - 4) / 2 })),
    seconds: 3.8,
    given,
    accent: "#ffc857",
    type: "brand",
  });

describe("a graphic the AI designs (ADR 0053, D5)", () => {
  it("is data: a path takes no code, nor an icon that is not on the list", () => {
    const path = { kind: "path", arrow: false, fill: null, stroke: "white", strokeWidth: 8 };
    const reads = (over: object) => graphicElementSchema.safeParse({ ...still, ...over }).success;
    expect(reads({ ...path, d: "M10 10 L200 300 A5 5 0 0 1 20 20 Z" })).toBe(true);
    expect(reads({ ...path, d: "url(https://x.com)" })).toBe(false);
    expect(reads({ kind: "icon", name: "script", x: 1, y: 1, size: 50, color: "white" })).toBe(
      false,
    );
  });

  it("measures its texts: size, edges, over each other, and seen over what is behind", () => {
    expect(check(full(text()))).toEqual([]);
    expect(check(full(text({ size: 30 })))[0]).toContain("no se lee");
    expect(check(full(text({ x: 40 })))[0]).toContain("se sale del lienzo");
    expect(check(full(text(), text({ text: "lugar", y: 270 })))[0]).toContain("se pisa");
    expect(check(full(text({ color: "ink" })))[0]).toContain("no se lee sobre");
    const box: GraphicElement = {
      kind: "box",
      x: 100,
      y: 100,
      width: 800,
      height: 300,
      round: 20,
      fill: "white",
      stroke: null,
      strokeWidth: 0,
      ...still,
    };
    expect(check(full(box, text()))[0]).toContain("no se lee sobre");
    expect(check(full(box, text({ color: "ink" })))).toEqual([]);
    const line = (d: string): GraphicElement => ({
      kind: "path",
      d,
      arrow: false,
      fill: null,
      stroke: "soft",
      strokeWidth: 6,
      ...still,
    });
    expect(check(full(line("M100 255 H 900"), text()))[0]).toContain("tachado");
    expect(check(full(line("M100 340 L 900 340"), text()))).toEqual([]);
    // Half under a card that comes later, and wider than its own.
    const card = { ...box, x: 560, width: 300, fill: "card" } as GraphicElement;
    expect(check(full(text(), card))[0]).toContain("queda a medias");
    const narrow = { ...box, x: 400, width: 200, fill: "card" } as GraphicElement;
    expect(check(full(narrow, text()))[0]).toContain("queda a medias");
  });

  it("writes only what was said or given, and no number of its own", () => {
    expect(check(full(text({ text: "Ganancias" })))[0]).toContain("no se dice");
    expect(check(full(text({ text: "to" })))[0]).toContain("no se dice");
    expect(check(full(text({ text: "40%" })))[0]).toContain("número 40");
    expect(check(full(text({ text: "40%" })), "un 40% menos")).toEqual([]);
  });

  it("each thing on its word: outside the moment, or too late, it goes back", () => {
    const on = (word: number | null, after = 0) => ({ on: word, after, how: "pop" as const });
    expect(check(full(text({ enter: on(7) })))).toEqual([]);
    expect(check(full(text({ enter: on(15) })))[0]).toContain("`on`");
    expect(check(full(text({ enter: on(null, 3.5) })))[0]).toContain("no se llega a ver");
    expect(check(full(text({ enter: on(10) })))[0]).toContain("no se llega a ver");
    const pieces = cutPieces(said, plan().pieces);
    const span = graphicSpan(graphic(), said, pieces);
    if (!span) throw new Error("no span");
    const [first, second] = timeElements(
      design(text(), text({ enter: on(6, 0.5) })),
      span,
      said,
      pieces,
    );
    expect(first?.start).toBe(0);
    // One second from word 4 to word 6, and half more.
    expect(second?.start).toBeCloseTo(span.frames * (1.5 / (span.frames / 30)), -1);
  });

  it("fills its canvas from the start, with icons that are seen", () => {
    expect(check(design(text()))[0]).toContain("se ven chicas");
    const late = { ...frame(), enter: { on: 6, after: 0, how: "fade" as const } };
    expect(check(design(late))[0]).toContain("queda vacío");
    const icon = (color: "accent" | "soft"): GraphicElement => ({
      kind: "icon",
      name: "mic",
      x: 500,
      y: 250,
      size: 200,
      color,
      ...still,
    });
    const yellow = { ...frame(), fill: "accent" } as GraphicElement;
    expect(check(design(frame(), icon("accent")))).toEqual([]);
    expect(check(design(yellow, icon("soft")))[0]).toContain("casi no se ve");
  });

  it("goes alone on screen and lasts what it takes to understand it", () => {
    const wrong = (over: Partial<CameraPlanDoc>) =>
      checkCameraGraphics(plan({ graphics: [graphic()], ...over }), said)[0]?.message ?? "";
    expect(wrong({})).toBe("");
    expect(wrong({ graphics: [graphic({ until: 5 })] })).toContain("entre 2 y 13");
    expect(wrong({ graphics: [graphic(), graphic({ at: 9, until: 15 })] })).toContain("anterior");
    const cover = { first: 8, last: 12 } as CameraPlanDoc["covers"][number];
    const covered = plan({ graphics: [graphic()], covers: [cover] });
    const problems = checkCameraGraphics(covered, said);
    expect(problems[0]?.message).toContain("una toma");
    expect(withoutBadParts(covered, problems)?.graphics).toEqual([]);
  });

  it("takes the shape that fits over the head, as wide as it was asked for", () => {
    const asset = {
      id: "a",
      ref: "v1",
      kind: "video",
      preparedFile: "edits/e1/prepared/v1.mp4",
      preparedAt: new Date(0),
      problem: null,
      width: 1080,
      height: 1920,
      seconds: 12,
      faces: null,
    };
    const input = {
      edit: { id: "e1", format: "9x16" },
      transcript: { ...said, assetId: "a", ref: "v1" },
      assets: [asset],
      brand: { accent: null, font: null },
      brandLogo: null,
      copies: "render",
      base: "",
    } as unknown as Omit<Parameters<typeof fitGraphics>[0], "plan">;
    const tall = graphic({ ratio: 1, design: null, y: 0.15 });
    const base = plan({ assetId: "a", camera: [], effects: [], signs: [], strong: [] });
    const [fitted] = fitGraphics({ ...input, plan: { ...base, graphics: [tall] } }).graphics ?? [];
    expect(fitted?.width).toBe(0.86);
    expect(fitted?.ratio).toBeLessThan(0.7);
    // One that is already drawn is not touched.
    const drawn = { ...tall, design: design(text()) };
    expect(fitGraphics({ ...input, plan: { ...base, graphics: [drawn] } }).graphics).toEqual([
      drawn,
    ]);
  });

  it("keeps the drawing of what did not change, and only that", () => {
    const asked = graphic({ design: null, y: 0.3 });
    expect(keepDesigns([asked], [graphic()])[0]?.design).toEqual(design(text()));
    expect(keepDesigns([{ ...asked, shows: "Otra cosa." }], [graphic()])[0]?.design).toBeNull();
  });

  it("by hand: moves with what comes in on each word, stretches, and goes with its words", () => {
    const enter = { on: 6, after: 0, how: "pop" } as const;
    const p = plan({ graphics: [graphic({ design: design(text({ enter })) })] });
    const item = { kind: "graphic", at: 4 } as const;
    const moved = moveItem(p, said, item, 7).graphics?.[0];
    expect(moved).toMatchObject({ at: 7, until: 13 });
    expect(moved?.design?.elements[0]?.enter.on).toBe(9);
    expect(stretchItem(p, item, 5).graphics?.[0]?.design?.elements[0]?.enter.on).toBe(5);
    expect(setGraphicText(p, 4, 0, "Tus gastos").graphics?.[0]?.design?.elements[0]).toMatchObject({
      text: "Tus gastos",
    });
    const cut = setWordsKept(p, said, { first: 4, last: 4 }, false);
    expect(cut.ok && cut.plan.graphics).toEqual([]);
    const inside = setWordsKept(p, said, { first: 6, last: 6 }, false);
    expect(inside.ok && inside.plan.graphics?.[0]?.design?.elements[0]?.enter.on).toBeNull();
  });
});
