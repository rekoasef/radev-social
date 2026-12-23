import { describe, expect, it } from "vitest";
import { parseLoudness } from "./measure-sound";

describe("the loudness ffmpeg prints", () => {
  it("reads the summary, not the lines before it", () => {
    const report = [
      "[Parsed_ebur128_1 @ 0x1] t: 1.0  M: -30.0 S:-120.7  I: -30.0 LUFS  LRA: 0.0 LU",
      "[Parsed_ebur128_1 @ 0x1] Summary:",
      "",
      "  Integrated loudness:",
      "    I:         -14.2 LUFS",
      "    Threshold: -24.5 LUFS",
      "",
      "  True peak:",
      "    Peak:       -1.3 dBFS",
    ].join("\n");
    expect(parseLoudness(report)).toEqual({ loudness: -14.2, peak: -1.3 });
    expect(parseLoudness("nada")).toEqual({ loudness: null, peak: null });
  });
});
