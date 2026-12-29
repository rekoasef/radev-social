import { describe, expect, it } from "vitest";
import type { Transcript } from "../transcript";
import { labelsWherePointed, lookSize, pointedPlaces, pointingLooks } from "./pointing";

const said = {
  seconds: 4,
  phrases: [
    {
      start: 0,
      end: 3,
      words: ["frases", "acá,", "y", "Acá."].map((word, id) => ({
        id,
        word,
        start: id * 0.5,
        end: id * 0.5 + 0.4,
      })),
    },
  ],
} as unknown as Transcript;

describe("where the person points (ADR 0053, D3)", () => {
  it("looks twice at each word that points, in the seconds of its recording", () => {
    const looks = pointingLooks(said);
    expect(looks.map((l) => l.at)).toEqual([1, 1, 3, 3]);
    expect(looks[0]).toEqual({ at: 1, part: 0, second: 0.8, word: "acá," });
    const parts = [
      { assetId: "a", ref: "v1", from: 0 },
      { assetId: "b", ref: "v2", from: 1 },
    ];
    expect(pointingLooks({ ...said, parts } as Transcript)[2]).toMatchObject({
      part: 1,
      second: 0.8,
    });
  });

  it("does not look at more than twelve words of a long talk", () => {
    const words = Array.from({ length: 50 }, (_, id) => ({ id, word: "acá", start: id, end: id }));
    const looks = pointingLooks({ seconds: 50, phrases: [{ start: 0, end: 50, words }] } as never);
    expect(looks.length).toBeLessThanOrEqual(24);
  });

  it("the text goes beyond the tip, to where the finger points, inside the frame", () => {
    const frame = lookSize({ width: 1080, height: 1350 });
    expect(frame).toEqual({ width: 800, height: 1000 });
    const finger = (bx: number, by: number, tx: number, ty: number) => ({
      at: 1,
      shows: "",
      finger: { base: { x: bx, y: by }, tip: { x: tx, y: ty } },
    });
    const place = (f: ReturnType<typeof finger>) => pointedPlaces([f], frame)[0]?.place;
    expect(place(finger(480, 600, 360, 600))).toEqual({ x: 0.15, y: 0.6 });
    expect(place(finger(400, 500, 400, 440))).toEqual({ x: 0.5, y: 0.2 });
    expect(place(finger(240, 600, 80, 600))).toEqual({ x: 0.05, y: 0.6 });
    expect(place(finger(400, 500, 404, 500))).toBeNull();
    expect(pointedPlaces([{ at: 1, shows: "", finger: null }], frame)[0]?.place).toBeNull();
  });

  it("puts a new text where they point and leaves the ones from before", () => {
    const label = (at: number) =>
      ({ at, until: null, text: "x", x: 0.6, y: 0.5, size: "medium", why: "" }) as const;
    const pointing = [
      { at: 1, shows: "", place: { x: 0.2, y: 0.3 } },
      { at: 3, shows: "", place: { x: 0.2, y: 0.6 } },
      { at: 5, shows: "", place: null },
    ];
    const placed = labelsWherePointed([label(1), label(3), label(5)], pointing, [label(3)]);
    expect(placed.map((l) => [l.x, l.y])).toEqual([
      [0.2, 0.3],
      [0.6, 0.5],
      [0.6, 0.5],
    ]);
  });
});
