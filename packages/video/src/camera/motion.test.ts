import { describe, expect, it } from "vitest";
import { byLetter, cameraMotionSchema, letterPace, lettersIn, marksTitle } from "./motion";

describe("how the texts come in (ADR 0048)", () => {
  it("has a long text all there before half of its time", () => {
    for (const motion of cameraMotionSchema.options.filter(byLetter)) {
      for (const letters of [3, 24, 80]) {
        for (const frames of [15, 36, 75]) {
          expect(letterPace(motion, letters, frames) * letters).toBeLessThanOrEqual(frames / 2);
        }
      }
    }
  });

  it("does not hurry a short one", () => {
    expect(letterPace("typewriter", 5, 90)).toBe(2);
    expect(letterPace("typewriter", 0, 90)).toBe(2);
  });

  it("counts the letters without the spaces", () => {
    expect(lettersIn("¿Qué  tal?")).toBe(8);
  });

  it("goes by letter or marks the title, never both", () => {
    for (const motion of cameraMotionSchema.options) {
      expect(byLetter(motion) && marksTitle(motion)).toBe(false);
    }
  });
});
