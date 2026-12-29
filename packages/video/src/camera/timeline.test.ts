import { describe, expect, it } from "vitest";
import type { Transcript } from "../transcript";
import { cutPieces, wordFrame } from "./cut";
import type { CameraPlanDoc } from "./plan";
import {
  endingWord,
  landingWord,
  moveItem,
  removeItem,
  stretchItem,
  trimPiece,
  trimRange,
} from "./timeline";

/** Three phrases of six words, half a second each, a second apart. */
const said = {
  seconds: 14,
  phrases: [0, 1, 2].map((p) => ({
    start: p * 4,
    end: p * 4 + 3,
    words: Array.from({ length: 6 }, (_, i) => ({
      id: p * 6 + i,
      word: `p${p * 6 + i}`,
      start: p * 4 + i * 0.5,
      end: p * 4 + (i + 1) * 0.5,
    })),
  })),
} as Transcript;
const plan = (over: Partial<CameraPlanDoc> = {}) =>
  ({
    pieces: [
      { first: 0, last: 5, why: "a" },
      { first: 7, last: 10, why: "b" },
      { first: 12, last: 17, why: "c" },
    ],
    covers: [],
    spelling: [],
    ...over,
  }) as unknown as CameraPlanDoc;
const label = (at: number, until: number | null = null) =>
  ({ at, until, text: "x", x: 0.5, y: 0.2, size: "medium", why: "" }) as const;
const frame = (p: CameraPlanDoc, id: number, edge: "start" | "end" = "start") =>
  wordFrame(said, cutPieces(said, p.pieces), id, edge) ?? -1;

describe("the timeline of an on-camera video (ADR 0053)", () => {
  it("what is dropped lands on the nearest word that stayed and is free", () => {
    const p = plan({ labels: [label(1), label(4)] });
    const item = { kind: "label", at: 1 } as const;
    expect(landingWord(p, said, [], item, frame(p, 8) + 3)).toBe(8);
    // 4 has another text; 11 is not in the video.
    expect([3, 5]).toContain(landingWord(p, said, [], item, frame(p, 4)));
    expect(moveItem(p, said, item, 8).labels?.map((l) => l.at)).toEqual([4, 8]);
    expect(moveItem(p, said, item, 4)).toBe(p);
    expect(moveItem(p, said, item, 11)).toBe(p);
  });

  it("a moved text lasts as many words as before, also over a cut", () => {
    const p = plan({ labels: [label(1, 3)] });
    expect(moveItem(p, said, { kind: "label", at: 1 }, 9).labels).toMatchObject([
      { at: 9, until: 12 },
    ]);
    expect(moveItem(p, said, { kind: "label", at: 1 }, 17).labels).toMatchObject([
      { at: 17, until: 17 },
    ]);
  });

  it("a transition only goes where the picture changes; a hit, on any word", () => {
    const p = plan({ effects: [{ at: 7, kind: "sweep", why: "" }] });
    expect(landingWord(p, said, [], { kind: "effect", at: 7 }, frame(p, 14))).toBe(12);
    const hit = plan({ effects: [{ at: 7, kind: "punch", why: "" }] });
    expect(landingWord(hit, said, [], { kind: "effect", at: 7 }, frame(hit, 14))).toBe(14);
  });

  it("the end is dragged to a word, never before it starts", () => {
    const p = plan({ hook: "Hola", big: [{ at: 8, text: "p8" }] });
    const item = { kind: "big", at: 8 } as const;
    expect(endingWord(p, said, item, 0)).toBe(8);
    expect(stretchItem(p, item, endingWord(p, said, item, frame(p, 10, "end"))).big).toEqual([
      { at: 8, text: "p8", until: 10 },
    ]);
    expect(stretchItem(p, item, 2)).toBe(p);
    expect(stretchItem(p, { kind: "hook" }, 3).hookUntil).toBe(3);
  });

  it("takes out only what was chosen", () => {
    const p = plan({ hook: "Hola", labels: [label(1), label(4)] });
    expect(removeItem(p, { kind: "label", at: 1 }).labels?.map((l) => l.at)).toEqual([4]);
    expect(removeItem(p, { kind: "hook" }).hook).toBe("");
  });

  it("the edges of a piece take in and leave out whole words, up to the next piece", () => {
    const p = plan();
    expect(trimRange(p, said, 7, "start", 32)).toEqual({ first: 7, last: 8, keep: false });
    expect(trimRange(p, said, 7, "start", -200)).toEqual({ first: 6, last: 6, keep: true });
    expect(trimRange(p, said, 7, "end", 200)).toEqual({ first: 11, last: 11, keep: true });
    expect(trimRange(p, said, 7, "end", -500)).toEqual({ first: 8, last: 10, keep: false });
    expect(trimRange(p, said, 7, "end", 3)).toBeNull();
    const longer = trimPiece(p, said, 7, "start", -15);
    expect(longer?.ok && longer.plan.pieces.map((x) => [x.first, x.last])).toEqual([
      [0, 5],
      [6, 10],
      [12, 17],
    ]);
  });
});
