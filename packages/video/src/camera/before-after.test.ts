import { describe, expect, it } from "vitest";
import type { EditTranscriptDoc } from "../transcript";
import {
  type BeforeAfterPiece,
  beforeAfterProps,
  fitLine,
  recordedAt,
  spokenTime,
} from "./before-after";
import {
  BEFORE_AFTER_CALL_MAX,
  beforeAfterSchema,
  canBeforeAfter,
  DEFAULT_BEFORE_AFTER,
  sameBeforeAfter,
} from "./before-after-doc";
import type { CameraVideoProps } from "./props";
import { CAMERA_TYPES, faceWidth } from "./type";

const piece = (at: number, frames: number, place: number): BeforeAfterPiece => ({
  at,
  frames,
  place,
  source: place,
  src: "prepared/v1.mp4",
});

describe("before and after", () => {
  it("shows each piece from its own recording, placed on all that was recorded", () => {
    const transcript = {
      assetId: "a",
      ref: "v1",
      seconds: 18,
      // The joined transcript leaves a second between the two.
      parts: [
        { assetId: "a", ref: "v1", from: 0, seconds: 12 },
        { assetId: "b", ref: "v2", from: 13, seconds: 5 },
      ],
      phrases: [],
    } as EditTranscriptDoc;
    const props = {
      pieces: [
        { from: 0, frames: 90, source: 30, person: 0 },
        { from: 90, frames: 60, source: 15, person: 1 },
      ],
      people: [{ src: "prepared/v1.mp4" }, { src: "prepared/v2.mp4" }],
      closing: null,
      accent: "#112233",
      font: null,
      type: "brand",
    } as unknown as CameraVideoProps;
    const made = beforeAfterProps(DEFAULT_BEFORE_AFTER, props, transcript, "render/video.mp4");
    expect(made).toMatchObject({ frames: 150, recorded: 17 * 30, after: "render/video.mp4" });
    expect(made.pieces).toEqual([
      { at: 0, frames: 90, src: "prepared/v1.mp4", source: 30, place: 30 },
      { at: 90, frames: 60, src: "prepared/v2.mp4", source: 15, place: 375 },
    ]);
  });

  it("runs over what was taken out on a cut, and stays at the end on the end card", () => {
    const pieces = [piece(0, 60, 100), piece(60, 60, 500)];
    expect(recordedAt(pieces, 0)).toBe(100);
    expect(recordedAt(pieces, 59)).toBe(159);
    expect(recordedAt(pieces, 60)).toBe(160);
    const middle = recordedAt(pieces, 64);
    expect(middle).toBeGreaterThan(160);
    expect(middle).toBeLessThan(500);
    expect(recordedAt(pieces, 70)).toBe(510);
    expect(recordedAt(pieces, 500)).toBe(560);
    expect(recordedAt([], 10)).toBe(0);
  });

  it("says how long it is, in seconds or in minutes", () => {
    expect(spokenTime(2405)).toEqual({ value: "80 s", unit: "" });
    expect(spokenTime(155 * 30)).toEqual({ value: "2:35", unit: "minutos " });
    expect(spokenTime(120 * 30).value).toBe("2:00");
  });

  it("makes a long line smaller so that it fits, in every type", () => {
    const longest = "M".repeat(BEFORE_AFTER_CALL_MAX);
    for (const { title } of Object.values(CAMERA_TYPES)) {
      expect(faceWidth(longest, title) * fitLine(longest, title, 916, 70)).toBeLessThanOrEqual(916);
      expect(fitLine("Hoy", title, 916, 70)).toBe(70);
    }
  });

  it("takes short texts, the call only if there is one, and only a vertical video", () => {
    expect(beforeAfterSchema.safeParse(DEFAULT_BEFORE_AFTER).success).toBe(true);
    expect(beforeAfterSchema.safeParse({ ...DEFAULT_BEFORE_AFTER, top: "  " }).success).toBe(false);
    expect(
      beforeAfterSchema.safeParse({ ...DEFAULT_BEFORE_AFTER, call: "x".repeat(50) }).success,
    ).toBe(false);
    expect(canBeforeAfter("9x16")).toBe(true);
    expect(canBeforeAfter("16x9")).toBe(false);
    expect(sameBeforeAfter(DEFAULT_BEFORE_AFTER, { ...DEFAULT_BEFORE_AFTER })).toBe(true);
    expect(sameBeforeAfter(DEFAULT_BEFORE_AFTER, null)).toBe(false);
  });
});
