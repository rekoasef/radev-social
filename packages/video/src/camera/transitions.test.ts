import { describe, expect, it } from "vitest";
import {
  CAMERA_TRANSITION_FRAMES,
  CAMERA_TRANSITION_LABELS,
  cameraTransitionSchema,
  cameraTransitions,
  TRANSITION_GAP,
  transitionMove,
} from "./transitions";

const AT = 100;
const LONG = 16 / 9;

describe.each(cameraTransitionSchema.options)("the transition «%s»", (kind) => {
  const cues = [{ kind, at: AT, side: 1 as const }];
  const { before, after } = CAMERA_TRANSITION_FRAMES[kind];

  it("lasts what it says, and leaves the rest of the video alone", () => {
    expect(transitionMove(cues, AT - before - 1)).toBeNull();
    expect(transitionMove(cues, AT - before)).not.toBeNull();
    expect(transitionMove(cues, AT + after - 1)).not.toBeNull();
    expect(transitionMove(cues, AT + after)).toBeNull();
    expect(CAMERA_TRANSITION_LABELS[kind].name).not.toBe("");
  });

  it("never shows an edge of the picture", () => {
    for (let frame = AT - before; frame < AT + after; frame++) {
      const move = transitionMove(cues, frame, LONG);
      if (!move) throw new Error("no move");
      const angle = (Math.abs(move.rotate) * Math.PI) / 180;
      // What it needs to be bigger: to turn, or to go to a side (and its colors with it).
      const turn = Math.cos(angle) + LONG * Math.sin(angle);
      const away = 1 + 2 * Math.max(Math.abs(move.x) + move.apart, Math.abs(move.y));
      expect(move.scale).toBeGreaterThanOrEqual(Math.max(turn, away) - 1e-9);
    }
  });
});

it("the strip covers the whole frame on the change", () => {
  expect(transitionMove([{ kind: "band", at: AT, side: 1 }], AT)?.band).toEqual({ from: 0, to: 1 });
});

describe("cameraTransitions", () => {
  const piece = (from: number, frames: number, person = 0) => ({ from, frames, person });
  const cover = (from: number, frames: number, over = {}) => ({
    from,
    frames,
    split: false,
    enter: "whip" as const,
    ...over,
  });
  const base = {
    kind: "zoom" as const,
    style: "lively" as const,
    pieces: [piece(0, 150), piece(150, 150), piece(300, 300)],
    covers: [],
    still: [],
    talk: 600,
  };
  const at = (over: Partial<Parameters<typeof cameraTransitions>[0]>) =>
    cameraTransitions({ ...base, ...over }).map((t) => t.at);

  it("goes on the cuts of the talk, to one side and then the other", () => {
    expect(cameraTransitions(base)).toEqual([
      { kind: "zoom", at: 150, side: 1 },
      { kind: "zoom", at: 300, side: -1 },
    ]);
  });

  it("never too many: with air between them, more in the sober style and with the flash", () => {
    const pieces = Array.from({ length: 20 }, (_, i) => piece(i * 60, 60));
    for (const style of ["lively", "energetic", "sober"] as const) {
      const all = at({ pieces, style, talk: 1200 });
      expect(all.length).toBeGreaterThan(2);
      for (const [i, one] of all.slice(1).entries()) {
        expect(one - (all[i] ?? 0)).toBeGreaterThanOrEqual(TRANSITION_GAP[style]);
      }
    }
    expect(at({ pieces, kind: "flash", talk: 1200 })).toEqual([60, 300, 540, 780, 1020]);
  });

  it("another recording first, then a take, and the cut near them stays plain", () => {
    expect(at({ pieces: [piece(0, 100), piece(100, 60), piece(160, 440, 1)] })).toEqual([160]);
    expect(at({ pieces: [piece(0, 150), piece(150, 450)], covers: [cover(200, 60)] })).toEqual([
      200,
    ]);
  });

  it("not under a take, in half a screen, on what stays still or on the end card", () => {
    expect(at({ covers: [cover(130, 60, { enter: "none" })] })).toEqual([300]);
    // The way back from it, if there is no cut of the talk near.
    const long = [piece(0, 150), piece(150, 450)];
    expect(at({ pieces: long, covers: [cover(130, 60, { enter: "none" })] })).toEqual([190]);
    expect(at({ covers: [cover(130, 60, { split: true })] })).toEqual([300]);
    expect(at({ still: [{ from: 140, frames: 40 }] })).toEqual([300]);
    expect(at({ talk: 303 })).toEqual([150]);
  });
});
