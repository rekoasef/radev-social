import { describe, expect, it } from "vitest";
import type { Transcript } from "../transcript";
import { cutPieces } from "./cut";
import { removeCameraMove, setCameraMove, setWordsKept } from "./edit";
import { type CameraMove, cameraRoomText, moveFeels, moveShots } from "./moves";
import { type CameraPlanDoc, checkCameraMoves, withoutBadParts } from "./plan";
import { cameraMove, zoomAt } from "./shots";

/** Two phrases of ten words of half a second, with a pause between them. */
const said: Transcript = {
  seconds: 12,
  phrases: [0, 6].map((start, p) => ({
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
const pieces = [
  { first: 0, last: 9, why: "" },
  { first: 10, last: 19, why: "" },
];
const cut = cutPieces(said, pieces);
const second = cut[1]?.from ?? 0;
const move = (at: number, over: Partial<CameraMove> = {}): CameraMove => ({
  at,
  zoom: 1.4,
  arrive: "cut",
  until: null,
  point: null,
  feel: "still",
  why: "Remata.",
  ...over,
});
const plan = (camera: CameraMove[], over: Partial<CameraPlanDoc> = {}) =>
  ({
    idea: "x",
    pieces,
    covers: [],
    spelling: [],
    removed: [],
    doubts: [],
    assetId: "a",
    request: null,
    camera,
    ...over,
  }) as unknown as CameraPlanDoc;
const size = { width: 1080, height: 1920 };

describe("the camera the AI decides (ADR 0053, D3)", () => {
  it("without decisions it does not move, not even on a cut", () => {
    const shots = moveShots([], said, cut);
    for (const f of [0, 60, second, second + 90]) expect(zoomAt(shots, f, 1)).toBe(1);
  });

  it("moves only where it was decided, and holds with no drift", () => {
    const shots = moveShots([move(10)], said, cut);
    expect(zoomAt(shots, second - 1, 1)).toBe(1);
    // With the cut itself, not when the word starts.
    expect(zoomAt(shots, second, 1)).toBe(1.4);
    expect(zoomAt(shots, second + 100, 1)).toBe(1.4);
  });

  it("a slow one gets there on its word, and the next starts from where it was", () => {
    const slow = move(2, { arrive: "slow", until: 7 });
    const shots = moveShots([slow], said, cut);
    const at = shots.find((s) => s.zoom === 1.4)?.at ?? 0;
    const over = shots.find((s) => s.zoom === 1.4)?.over ?? 0;
    expect(over).toBeGreaterThan(60);
    const halfway = zoomAt(shots, at + Math.round(over / 2), 1);
    expect(halfway).toBeGreaterThan(1.15);
    expect(halfway).toBeLessThan(1.25);
    expect(zoomAt(shots, at + over, 1)).toBe(1.4);
    const glide = moveShots([move(2), move(5, { zoom: 1, arrive: "glide" })], said, cut);
    const start = glide.at(-1)?.at ?? 0;
    expect(zoomAt(glide, start, 1)).toBe(1.4);
    expect(zoomAt(glide, start + 18, 1)).toBe(1);
  });

  it("never brings the face closer than it can go", () => {
    const shots = moveShots([move(10, { zoom: 2 })], said, cut, { faceHeight: () => 0.3 });
    expect(zoomAt(shots, second, 1)).toBeCloseTo(0.38 / 0.3);
  });

  it("looks at a point without losing the face nor showing an edge", () => {
    const point = { x: 0.95, y: 0.7 };
    const shots = moveShots([move(10, { zoom: 1.5, point })], said, cut, { pointAt: (p) => p });
    const face = { x: 0.4, y: 0.35, h: 0.2 };
    const at = cameraMove(shots, second, face, 1.5, size);
    const onFace = cameraMove([], second, face, 1.5, size);
    expect(at.x).toBeLessThan(onFace.x);
    expect(at.x).toBeGreaterThanOrEqual(size.width * (1 - 1.5));
    const left = face.x * size.width * 1.5 + at.x - (0.2 * size.height * 1.5 * 0.75) / 2;
    expect(left).toBeGreaterThan(0);
  });

  it("stops looking at a point when another recording comes in", () => {
    const moves = [move(2, { point: { x: 0.9, y: 0.5 } })];
    const shots = moveShots(moves, said, cut, { pointAt: (p) => p, changeAfter: () => second });
    expect(shots.at(-1)).toMatchObject({ at: second, zoom: 1.4 });
    expect(shots.at(-1)?.point).toBeUndefined();
  });

  it("has a pulse only where it was asked", () => {
    const shots = moveShots([move(2, { feel: "handheld" }), move(10)], said, cut);
    const cues = moveFeels(shots, [], 330);
    expect(cues).toHaveLength(1);
    expect(cues[0]).toMatchObject({ kind: "handheld" });
    expect((cues[0]?.from ?? 0) + (cues[0]?.frames ?? 0)).toBe(second);
  });

  it("refuses what cannot be, and leaves out only that decision", () => {
    const wrong = plan([move(2), move(6, { arrive: "slow", until: 12 }), move(11), move(40)]);
    const problems = checkCameraMoves(wrong, said);
    expect(problems.map((p) => p.camera)).toEqual([1, 3]);
    expect(withoutBadParts(wrong, problems)?.camera?.map((m) => m.at)).toEqual([2, 11]);
    expect(checkCameraMoves(plan([]), said)).toEqual([]);
  });

  it("asks for the camera open under a big text", () => {
    const big = [{ at: 12, text: "w12" }];
    expect(checkCameraMoves(plan([move(10)], { big }), said)).toHaveLength(1);
    const open = [move(10), move(12, { zoom: 1 }), move(17)];
    expect(checkCameraMoves(plan(open, { big }), said)).toEqual([]);
    const hook = { hook: "w0 w1", hookBehind: true };
    expect(checkCameraMoves(plan([move(1)], hook), said)).toHaveLength(1);
    expect(checkCameraMoves(plan([move(6)], hook), said)).toEqual([]);
  });

  it("is corrected by hand, and goes with the words that go", () => {
    const start = plan([move(2, { arrive: "slow", until: 7 })]);
    expect(setCameraMove(start, 2, { zoom: 1.2 }).camera?.[0]).toMatchObject({
      zoom: 1.2,
      until: 7,
    });
    expect(setCameraMove(start, 12, {}).camera?.map((m) => m.at)).toEqual([2, 12]);
    expect(setCameraMove(start, 40, {}).camera).toHaveLength(1);
    expect(removeCameraMove(start, 2).camera).toEqual([]);
    const without = (first: number) => {
      const result = setWordsKept(start, said, { first, last: first }, false);
      return result.ok ? result.plan.camera : null;
    };
    expect(without(2)).toEqual([]);
    expect(without(7)?.[0]).toMatchObject({ at: 2, until: null });
  });

  it("tells the AI how close it can get in each stretch", () => {
    const recording = { from: 0, width: 1080, height: 1920 };
    const faces = [
      { at: 1, x: 0.5, y: 0.4, h: 0.2 },
      { at: 8, x: 0.5, y: 0.4, h: 0.38 },
    ];
    expect(cameraRoomText(said, [{ ...recording, faces }], size)?.split("\n")).toHaveLength(2);
    expect(cameraRoomText(said, [{ ...recording, faces: null }], size)).toBeNull();
  });
});
