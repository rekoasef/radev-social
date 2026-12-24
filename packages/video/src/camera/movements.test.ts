import { describe, expect, it } from "vitest";
import { cameraMovementSchema, cameraMovements, type MovementMove, movementAt } from "./movements";

const SIZES = [
  { width: 1080, height: 1920 },
  { width: 1920, height: 1080 },
];

/** A corner of the frame, back in the picture before it moved: from the middle, in halves. */
function source(
  move: MovementMove,
  { width, height }: (typeof SIZES)[number],
  cx: number,
  cy: number,
) {
  const px = (cx * width) / 2 - move.x * width;
  const py = (cy * height) / 2 - move.y * height;
  const a = (-move.rotate * Math.PI) / 180;
  const x = px * Math.cos(a) - py * Math.sin(a);
  const y = px * Math.sin(a) + py * Math.cos(a);
  return { u: x / move.scale / (width / 2), v: y / move.scale / (height / 2) };
}

describe.each(cameraMovementSchema.options)("the movement «%s»", (kind) => {
  it("goes only on its part, moves, and never shows an edge", () => {
    for (const size of SIZES) {
      for (const side of [-1, 1] as const) {
        const cues = [
          { kind, from: 30, frames: 90, side, reach: 0.4, settles: false, late: false },
        ];
        expect(movementAt(cues, 29, size)).toBeNull();
        expect(movementAt(cues, 120, size)).toBeNull();
        const seen = new Set<string>();
        for (let frame = 30; frame < 120; frame++) {
          const move = movementAt(cues, frame, size);
          if (!move) throw new Error("no move");
          seen.add(JSON.stringify(move));
          expect(move.zoom).toBeGreaterThanOrEqual(0);
          for (const cx of [-1, 1]) {
            for (const cy of [-1, 1]) {
              const { u, v } = source(move, size, cx, cy);
              expect(Math.abs(u)).toBeLessThanOrEqual(1 + 1e-9);
              expect(Math.abs(v)).toBeLessThanOrEqual(1 + 1e-9);
            }
          }
        }
        expect(seen.size).toBeGreaterThan(2);
      }
    }
  });
});

describe("cameraMovements", () => {
  const SIZE = { width: 1080, height: 1920 };
  const shots = [
    { at: 0, zoom: 1.35, soft: false },
    { at: 200, zoom: 1.75, soft: false },
  ];
  const base = {
    kind: "push" as const,
    style: "lively" as const,
    pieces: [
      { from: 0, frames: 200 },
      { from: 200, frames: 100 },
    ],
    shots,
    still: [],
  };

  it("on every piece, to one side and then the other, closer only as far as the style goes", () => {
    const cues = cameraMovements(base);
    expect(cues.map((c) => [c.from, c.frames, c.side])).toEqual([
      [0, 200, 1],
      [200, 100, -1],
    ]);
    expect(cues[0]?.reach).toBe(0.4);
    expect(cues[1]?.reach).toBeCloseTo(0.25);
  });

  it("still while a text needs it, and without a jump before and after", () => {
    const still = [{ from: 80, frames: 40 }];
    const cues = cameraMovements({ ...base, still });
    expect(cues.map((c) => [c.from, c.frames, c.late, c.settles])).toEqual([
      [0, 80, false, true],
      [120, 80, true, false],
      [200, 100, false, false],
    ]);
    expect(movementAt(cues, 79, SIZE)?.zoom).toBe(0);
    expect(movementAt(cues, 100, SIZE)).toBeNull();
    expect(movementAt(cues, 120, SIZE)?.zoom).toBe(0);
    for (let frame = 1; frame < 200; frame++) {
      const step =
        (movementAt(cues, frame, SIZE)?.zoom ?? 0) - (movementAt(cues, frame - 1, SIZE)?.zoom ?? 0);
      expect(Math.abs(step)).toBeLessThan(0.05);
    }
  });

  it("not on what is too short, and the ones that open a piece only at its start", () => {
    const still = [
      { from: 40, frames: 80 },
      { from: 160, frames: 60 },
    ];
    expect(cameraMovements({ ...base, still }).map((c) => c.from)).toEqual([220]);
    expect(cameraMovements({ ...base, still, kind: "tilt" })).toEqual([]);
    expect(cameraMovements({ ...base, kind: "pull" })).toHaveLength(2);
  });
});
