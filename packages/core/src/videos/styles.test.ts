import { describe, expect, it } from "vitest";
import { nextVideoStyle, VIDEO_STYLES, type VideoStyle } from "./styles";

describe("nextVideoStyle (ADR 0040)", () => {
  it("starts with the first style, and after the old videos (all Archivo) tries another", () => {
    expect(nextVideoStyle([])).toBe(VIDEO_STYLES[0]);
    expect(nextVideoStyle(["archivo", "archivo", "archivo"])).not.toBe("archivo");
  });

  it("never repeats the previous video's style, and goes through all of them", () => {
    const made: VideoStyle[] = [];
    for (let i = 0; i < VIDEO_STYLES.length * 3; i++) made.unshift(nextVideoStyle(made));
    for (const [i, style] of made.entries()) {
      const before = made.slice(i + 1, i + VIDEO_STYLES.length);
      expect(before).not.toContain(style);
    }
    expect(new Set(made).size).toBe(VIDEO_STYLES.length);
  });

  it("counts the ones the operator picked by hand", () => {
    expect(nextVideoStyle(["noticiero", "noticiero", "archivo"])).toBe("archivo");
  });
});
