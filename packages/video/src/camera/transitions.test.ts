import { describe, expect, it } from "vitest";
import {
  CAMERA_TRANSITION_FRAMES,
  CAMERA_TRANSITION_LABELS,
  cameraTransitionSchema,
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

it("the strip and the lids cover the whole frame on the change", () => {
  const on = (kind: "band" | "blink") => transitionMove([{ kind, at: AT, side: 1 }], AT);
  expect(on("band")?.band).toEqual({ from: 0, to: 1 });
  expect(on("blink")?.lids).toBe(1);
});
