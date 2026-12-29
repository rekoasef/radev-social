import { describe, expect, it } from "vitest";
import type { Transcript } from "../transcript";
import { cutPieces } from "./cut";
import { removeCameraEffect, setCameraEffect, setWordsKept } from "./edit";
import { type CameraEffectKind, type EffectsScene, effectCues, placeEffects } from "./effects";
import { cameraSoundMake } from "./mix";
import { type CameraPlanDoc, checkCameraEffects, withoutBadParts } from "./plan";

/** Three phrases of ten words of half a second, with a pause between them. */
const said: Transcript = {
  seconds: 18,
  phrases: [0, 6, 12].map((start, p) => ({
    start,
    end: start + 5,
    words: Array.from({ length: 10 }, (_, i) => ({
      id: p * 10 + i,
      word: `w${p * 10 + i}`,
      start: start + i * 0.5,
      end: start + i * 0.5 + 0.4,
    })),
  })),
} as Transcript;
const pieces = [0, 10, 20].map((first) => ({ first, last: first + 9, why: "" }));
const cut = cutPieces(said, pieces);
const [, second, third] = cut.map((p) => p.from);
const scene = (over: Partial<EffectsScene> = {}): EffectsScene => ({
  transcript: said,
  pieces: cut,
  covers: [],
  still: [],
  ...over,
});
const place = (list: [number, CameraEffectKind][], over: Partial<EffectsScene> = {}) => {
  const { placed, problems } = placeEffects(
    list.map(([at, kind]) => ({ at, kind, why: "" })),
    scene(over),
  );
  return { at: placed.map((p) => p.at), bad: problems.map((p) => p.index) };
};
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

describe("the effects the AI decides (ADR 0053, D3)", () => {
  it("a transition goes with its cut, and only where there is one", () => {
    expect(
      place([
        [10, "zoom"],
        [20, "sweep"],
      ]),
    ).toEqual({ at: [second, third], bad: [] });
    expect(
      place([
        [0, "zoom"],
        [13, "zoom"],
        [40, "zoom"],
      ]),
    ).toEqual({ at: [], bad: [0, 1, 2] });
  });

  it("where a take comes in and where it leaves, not on a cut under it", () => {
    const from = (second ?? 0) - 40;
    const covers = [{ from, frames: 100, split: false, first: 8, last: 12 }];
    expect(
      place(
        [
          [8, "zoom"],
          [13, "zoom"],
        ],
        { covers },
      ),
    ).toEqual({
      at: [from, from + 100],
      bad: [],
    });
    expect(
      place(
        [
          [10, "zoom"],
          [11, "shake"],
        ],
        { covers },
      ).bad,
    ).toEqual([0, 1]);
    const split = [{ from, frames: 100, split: true, first: 8, last: 12 }];
    expect(
      place(
        [
          [10, "zoom"],
          [11, "shake"],
        ],
        { covers: split },
      ).bad,
    ).toEqual([0]);
  });

  it("nothing moves the picture under a big text, but a shake may land with it", () => {
    const still = [{ from: second ?? 0, frames: 60 }];
    expect(
      place(
        [
          [10, "zoom"],
          [11, "punch"],
        ],
        { still },
      ).bad,
    ).toEqual([0, 1]);
    expect(place([[10, "shake"]], { still }).bad).toEqual([]);
  });

  it("two of them never step on each other", () => {
    expect(
      place([
        [10, "zoom"],
        [10, "shake"],
        [15, "punch"],
      ]).bad,
    ).toEqual([1]);
  });

  it("turns them into what the composition draws, to one side and the other", () => {
    const { transitions, accents } = effectCues([
      { kind: "sweep", at: 100 },
      { kind: "leak", at: 200 },
      { kind: "sweep", at: 300 },
    ]);
    expect(transitions.map((t) => t.side)).toEqual([1, -1]);
    expect(accents).toEqual([{ kind: "leak", at: 200, side: 1 }]);
  });

  it("gives back what cannot be, and leaves out only that", () => {
    const wrong = plan({
      effects: [
        { at: 10, kind: "zoom", why: "a" },
        { at: 14, kind: "spin", why: "b" },
      ],
    });
    const problems = checkCameraEffects(wrong, said, []);
    expect(problems.map((p) => p.effect)).toEqual([1]);
    expect(withoutBadParts(wrong, problems)?.effects?.map((e) => e.at)).toEqual([10]);
    const big = [{ at: 10, text: "w10" }];
    expect(checkCameraEffects({ ...wrong, big }, said, [])).toHaveLength(2);
    expect(checkCameraEffects(plan({}), said, [])).toEqual([]);
  });

  it("is corrected by hand, and goes with the words that go", () => {
    const start = plan({ effects: [{ at: 10, kind: "zoom", why: "a" }] });
    expect(setCameraEffect(start, 10, "blur").effects).toEqual([{ at: 10, kind: "blur", why: "" }]);
    expect(setCameraEffect(start, 40, "blur")).toBe(start);
    expect(removeCameraEffect(start, 10).effects).toEqual([]);
    const result = setWordsKept(start, said, { first: 10, last: 10 }, false);
    expect(result.ok && result.plan.effects).toEqual([]);
  });

  it("coming back from a take only sounds if it was asked for", () => {
    const whooshes = (decided: boolean, at: number[]) =>
      cameraSoundMake({
        plan: plan({}),
        transcript: said,
        pieces: cut,
        covers: [{ from: 60, frames: 60, enter: decided ? "cut" : "whip" }],
        transitions: at.map((f) => ({ kind: "sweep", at: f, side: 1 })),
        decided,
        signs: [],
        steps: null,
        compare: null,
        closing: null,
        strong: [],
        frames: 450,
        uploaded: false,
      }).effects?.filter((c) => c.kind === "whoosh").length;
    expect(whooshes(false, [])).toBe(2);
    expect(whooshes(true, [])).toBe(0);
    expect(whooshes(true, [60])).toBe(1);
  });
});
