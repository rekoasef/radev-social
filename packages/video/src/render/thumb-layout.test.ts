import { describe, expect, it } from "vitest";
import { lineWidth, thumbImageBox, thumbTextSize } from "./thumb-layout";

describe("thumbImageBox", () => {
  it("keeps a landscape photo in the top part of the vertical thumbnail", () => {
    const box = thumbImageBox({ format: "9x16", aspect: 0.66, width: 1080, height: 1920 });
    expect(box.height).toBeLessThan(1920);
  });

  it("fills the frame with a portrait photo, and always in horizontal", () => {
    expect(thumbImageBox({ format: "9x16", aspect: 1.4, width: 1080, height: 1920 }).height).toBe(
      1920,
    );
    expect(thumbImageBox({ format: "16x9", aspect: 0.66, width: 1280, height: 720 }).height).toBe(
      720,
    );
  });
});

describe("thumbTextSize", () => {
  it("shrinks with the longest line so it never leaves the frame", () => {
    const short = thumbTextSize({ format: "9x16", lines: ["EL ROBO"], width: 960 });
    const long = thumbTextSize({ format: "9x16", lines: ["EL ROBO", "DESAPARECIDO"], width: 960 });
    expect(long).toBeLessThan(short);
    expect(long * lineWidth("DESAPARECIDO")).toBeLessThanOrEqual(960);
  });

  it("gives wide letters more room than narrow ones", () => {
    const size = (line: string) => thumbTextSize({ format: "16x9", lines: [line], width: 1168 });
    expect(size("TUTANKAMÓN")).toBeLessThan(size("ILLIMITILI"));
    expect(size("TUTANKAMÓN") * lineWidth("TUTANKAMÓN")).toBeLessThanOrEqual(1168);
  });

  it("is capped so three lines fit in the horizontal one", () => {
    expect(thumbTextSize({ format: "16x9", lines: ["A", "B", "C"], width: 1168 })).toBe(140);
  });
});
