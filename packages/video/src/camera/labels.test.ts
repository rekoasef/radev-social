import { describe, expect, it } from "vitest";
import type { Transcript } from "../transcript";
import { cutPieces } from "./cut";
import { removeCameraLabel, setCameraLabel, setWordsKept } from "./edit";
import { type CameraLabel, hideSaid, labelBlock, labelSpan, placeLabel } from "./labels";
import {
  bigUntil,
  type CameraPlanDoc,
  checkCameraLabels,
  hookFrames,
  withoutBadParts,
} from "./plan";

const text =
  "hoy poné frases acá acá y acá para ver si todo queda bien puesto en su lugar ahora dale".split(
    " ",
  );
/** Half a second per word, in two phrases. */
const said: Transcript = {
  seconds: 12,
  phrases: [text.slice(0, 9), text.slice(9)].map((words, p) => ({
    start: p * 6,
    end: p * 6 + 5,
    words: words.map((word, i) => ({
      id: p * 9 + i,
      word,
      start: p * 6 + i * 0.5,
      end: p * 6 + i * 0.5 + 0.4,
    })),
  })),
} as Transcript;
const pieces = [
  { first: 0, last: 8, why: "" },
  { first: 9, last: 17, why: "" },
];
const cut = cutPieces(said, pieces);
const label = (at: number, over: Partial<CameraLabel> = {}): CameraLabel => ({
  at,
  until: null,
  text: "Todo queda",
  x: 0.2,
  y: 0.3,
  size: "medium",
  why: "",
  ...over,
});
const plan = (over: Partial<CameraPlanDoc>) =>
  ({
    idea: "x",
    pieces,
    covers: [],
    spelling: [],
    removed: [],
    doubts: [],
    assetId: "a",
    request: null,
    ...over,
  }) as unknown as CameraPlanDoc;

describe("the free texts (ADR 0053, D3)", () => {
  it("stay until their word, or what it takes to read them, never a blink", () => {
    const reading = labelSpan(label(3), said, cut);
    expect(reading?.frames).toBe(45);
    expect(labelSpan(label(3, { until: 6 }), said, cut)?.frames).toBeGreaterThan(55);
    expect(labelSpan(label(3, { until: 3 }), said, cut)?.frames).toBe(36);
    expect(labelSpan(label(40), said, cut)).toBeNull();
  });

  it("go where they were asked for, and move only if they touch something", () => {
    const block = { width: 0.3, height: 0.1 };
    expect(placeLabel({ x: 0.3, y: 0.3 }, block, [])).toEqual({ x: 0.3, y: 0.3 });
    const face = { left: 0.35, right: 0.7, top: 0.2, bottom: 0.5 };
    const moved = placeLabel({ x: 0.4, y: 0.25 }, block, [face]);
    expect(
      moved.x + 0.15 <= face.left || moved.y + 0.05 <= face.top || moved.y - 0.05 >= face.bottom,
    ).toBe(true);
    const corner = placeLabel({ x: 1, y: 1 }, block, []);
    expect(corner.x + 0.15).toBeLessThanOrEqual(0.95);
    expect(corner.y + 0.05).toBeLessThanOrEqual(0.88);
  });

  it("break into lines and never cut a word", () => {
    const frame = { width: 1080, height: 1920 };
    const long = labelBlock(
      { text: "Todos tus gastos en un solo lugar", size: "large" },
      "brand",
      frame,
    );
    expect(long.lines.length).toBeGreaterThan(1);
    expect(long.width).toBeLessThanOrEqual(1080 * 0.62 + 1);
    const narrow = labelBlock({ text: "Todo en un lugar", size: "medium" }, "brand", frame, 0.32);
    expect(narrow.lines.length).toBeGreaterThan(1);
    const word = labelBlock({ text: "Extraordinariamente", size: "large" }, "impact", frame);
    expect(word.lines).toHaveLength(1);
    expect(word.width).toBeLessThanOrEqual(1080 * 0.62 + 1);
  });

  it("say only what was said or what the client wrote", () => {
    const check = (l: CameraLabel, given = "") =>
      checkCameraLabels(plan({ labels: [l] }), said, given).length;
    expect(check(label(3))).toBe(0);
    expect(check(label(3, { text: "Gastos claros" }))).toBe(1);
    expect(check(label(3, { text: "Gastos claros" }), "poné «gastos claros»")).toBe(0);
    expect(check(label(3, { text: "Todo a 500" }))).toBe(1);
    expect(check(label(3, { text: "Todo a 500" }), "sale 500 pesos")).toBe(0);
    expect(check(label(3, { until: 1 }))).toBe(1);
    expect(check(label(40))).toBe(1);
  });

  it("no more than three at once, and only the one that is too many goes", () => {
    const labels = [3, 4, 6, 7].map((at) => label(at, { until: 8 }));
    const crowded = plan({ labels });
    const problems = checkCameraLabels(crowded, said, "");
    expect(problems.map((p) => p.label)).toEqual([3]);
    expect(withoutBadParts(crowded, problems)?.labels).toHaveLength(3);
  });

  it("are changed by hand, and go with the words that go", () => {
    const start = setCameraLabel(plan({}), 3, { text: "Gastos" });
    expect(start.labels).toMatchObject([{ at: 3, text: "Gastos", until: null }]);
    expect(setCameraLabel(start, 3, { x: 0.8 }).labels?.[0]).toMatchObject({
      text: "Gastos",
      x: 0.8,
    });
    expect(setCameraLabel(start, 3, { text: " " }).labels).toEqual([]);
    expect(removeCameraLabel(start, 3).labels).toEqual([]);
    const until = setCameraLabel(start, 3, { until: 6 });
    const without = setWordsKept(until, said, { first: 6, last: 6 }, false);
    expect(without.ok && without.plan.labels?.[0]?.until).toBeNull();
  });

  it("the other texts last until their word too", () => {
    const usual = bigUntil(said, cut, { at: 3, text: "acá" }, 0);
    expect(bigUntil(said, cut, { at: 3, text: "acá", until: 6 }, 0)).toBeGreaterThan(usual);
    expect(hookFrames({}, said, cut)).toBe(72);
    expect(hookFrames({ hookUntil: 6 }, said, cut)).toBeGreaterThan(72);
  });

  it("the captions do not repeat what a big text is saying", () => {
    const words = text.map((word, i) => ({ word, start: i * 0.5 }));
    const shown = hideSaid(words, [{ text: "TODO QUEDA", from: 150, frames: 60 }]);
    expect(shown.filter((w) => w.hidden).map((w) => w.word)).toEqual(["todo", "queda"]);
    expect(shown).toHaveLength(words.length);
    // The same words, said at another time, are captions.
    expect(
      hideSaid(words, [{ text: "todo queda", from: 0, frames: 30 }]).some((w) => w.hidden),
    ).toBe(false);
  });
});
