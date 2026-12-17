import { describe, expect, it } from "vitest";
import {
  PROMPTER_SIZES,
  PROMPTER_SPEEDS,
  prompterPixelsPerSecond,
  prompterSeconds,
  speedLabel,
  step,
} from "./teleprompter";

describe("teleprompter", () => {
  it("goes through the text in the time it takes to say it, at ×1", () => {
    expect(prompterPixelsPerSecond({ distance: 1800, spokenSeconds: 45, speed: 1 })).toBe(40);
    expect(prompterPixelsPerSecond({ distance: 1800, spokenSeconds: 45, speed: 1.2 })).toBeCloseTo(
      48,
    );
    expect(prompterSeconds(45, 0.9)).toBe(50);
  });

  it("never goes backwards nor divides by zero", () => {
    expect(prompterPixelsPerSecond({ distance: -10, spokenSeconds: 0, speed: 1 })).toBe(0);
    expect(prompterPixelsPerSecond({ distance: 100, spokenSeconds: 0, speed: 1 })).toBe(100);
  });

  it("steps through the speeds and sizes without leaving them", () => {
    expect(step(PROMPTER_SPEEDS, 1, 1)).toBe(1.1);
    expect(step(PROMPTER_SPEEDS, 1.4, 1)).toBe(1.6);
    expect(step(PROMPTER_SPEEDS, 1.6, 1)).toBe(1.6);
    expect(step(PROMPTER_SPEEDS, 0.6, -1)).toBe(0.6);
    expect(step(PROMPTER_SIZES, 42, -1)).toBe(32);
    expect(step(PROMPTER_SIZES, 50, 1)).toBe(68);
    expect(speedLabel(1)).toBe("×1,0");
  });
});
