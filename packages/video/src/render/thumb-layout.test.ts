import { describe, expect, it } from "vitest";
import {
  balancedLines,
  lineWidth,
  splitTitle,
  thumbImageBox,
  thumbTitleLayout,
} from "./thumb-layout";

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

const VASENA = "Vasena, 1919: la huelga obrera que terminó en pogromo en Once";

describe("splitTitle", () => {
  it("puts the subject before the colon and the rest after it", () => {
    expect(splitTitle(VASENA)).toEqual({
      head: "Vasena, 1919",
      tail: "la huelga obrera que terminó en pogromo en Once",
    });
  });

  it("keeps a title without a colon whole", () => {
    expect(splitTitle("El plan de 1876 para robar el cuerpo de Lincoln")).toEqual({
      head: "El plan de 1876 para robar el cuerpo de Lincoln",
      tail: "",
    });
    expect(splitTitle("Algo: ")).toEqual({ head: "Algo:", tail: "" });
  });
});

describe("balancedLines", () => {
  it("keeps every word, in order, and evens the lines out", () => {
    const lines = balancedLines("la huelga obrera que terminó en pogromo en Once", 3);
    expect(lines).toHaveLength(3);
    expect(lines.join(" ")).toBe("la huelga obrera que terminó en pogromo en Once");
    const widths = lines.map(lineWidth);
    expect(Math.max(...widths) / Math.min(...widths)).toBeLessThan(1.6);
  });

  it("never makes more lines than words", () => {
    expect(balancedLines("Vasa", 3)).toEqual(["Vasa"]);
  });
});

describe("thumbTitleLayout", () => {
  const all = (t: ReturnType<typeof thumbTitleLayout>) =>
    [...t.head.lines, ...(t.tail?.lines ?? [])].join(" ");

  for (const [format, width] of [
    ["16x9", 1168],
    ["9x16", 960],
  ] as const) {
    it(`says the whole title, inside the frame (${format})`, () => {
      const t = thumbTitleLayout({ format, title: VASENA, width });
      expect(all(t)).toBe("Vasena, 1919 la huelga obrera que terminó en pogromo en Once");
      expect(t.head.lines).toEqual(["Vasena, 1919"]);
      for (const block of [t.head, t.tail]) {
        for (const line of block?.lines ?? []) {
          expect(lineWidth(line) * (block?.size ?? 0)).toBeLessThanOrEqual(width);
        }
      }
      // The subject is the big part.
      expect(t.head.size).toBeGreaterThan((t.tail?.size ?? 0) * 1.5);
    });
  }

  it("fits the longest title in the horizontal one without covering the image", () => {
    const title = "Hinterkaifeck, 1922: seis muertos y un asesino que se quedó a vivir allí";
    const t = thumbTitleLayout({ format: "16x9", title, width: 1168 });
    const height = (b: { lines: string[]; size: number }) => b.lines.length * b.size * 1.06;
    expect(height(t.head) + t.gap + (t.tail ? height(t.tail) : 0)).toBeLessThanOrEqual(440);
    expect(t.tail?.size).toBeGreaterThanOrEqual(40);
  });

  it("wraps a title without a colon as one big block", () => {
    const t = thumbTitleLayout({
      format: "9x16",
      title: "El plan de 1876 para robar el cuerpo de Lincoln",
      width: 960,
    });
    expect(t.tail).toBeNull();
    expect(t.head.lines.length).toBeGreaterThan(1);
  });
});
