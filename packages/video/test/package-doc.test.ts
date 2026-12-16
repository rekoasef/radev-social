import { describe, expect, it } from "vitest";
import { packageDocSchema, thumbnailProps } from "../src";
import { monaCandidates, monaPublication } from "./fixtures";

const pub = monaPublication();
const image = (aspect: number) => ({ ...monaCandidates()[0]!, width: 1000, height: 1000 * aspect });

describe("thumbnailProps", () => {
  it("uses the chosen framing as is in 9:16 and for a landscape image in 16:9", () => {
    expect(thumbnailProps(pub, image(2), "9x16").view).toEqual({
      cx: pub.thumbnail.cx,
      cy: pub.thumbnail.cy,
      vw: pub.thumbnail.vw,
    });
    expect(thumbnailProps(pub, image(0.7), "16x9").view.vw).toBe(pub.thumbnail.vw);
  });

  it("opens the framing and moves the subject right for a tall photo in 16:9", () => {
    const v = thumbnailProps(pub, image(1.5), "16x9").view;
    expect(v.vw).toBeGreaterThan(pub.thumbnail.vw);
    expect(v.vw).toBeLessThanOrEqual(1);
    expect(v.cx).toBeLessThan(pub.thumbnail.cx);
  });

  it("says the video's title, with the accent and the image file", () => {
    const p = thumbnailProps(pub, image(1.5), "9x16");
    expect(p).toMatchObject({
      title: pub.title,
      accent: pub.thumbnail.accent,
      image: image(1.5).file,
    });
  });

  it("an old package with the AI's texts still reads, and its thumbnail says the title", () => {
    const old = {
      ...pub,
      thumbnail: { ...pub.thumbnail, kicker: "CASO REAL", lines: ["EL ROBO", "SIN RASTRO"] },
    };
    const doc = { publication: old, credits: "c", descriptionNormal: "a" };
    const parsed = packageDocSchema.safeParse({ ...doc, thumbnails: { "16x9": "package/y.png" } });
    expect(parsed.success).toBe(true);
    if (!parsed.success) return;
    expect(thumbnailProps(parsed.data.publication, image(0.7), "16x9").title).toBe(pub.title);
  });
});

describe("packageDocSchema", () => {
  it("accepts a complete document and rejects one without descriptions", () => {
    const doc = {
      publication: pub,
      descriptionNormal: "a",
      descriptionShort: "b",
      credits: "c",
      thumbnails: { "9x16": "package/x.png", "16x9": "package/y.png" },
    };
    expect(packageDocSchema.safeParse(doc).success).toBe(true);
    const { descriptionNormal: _d, descriptionShort: _s, ...bad } = doc;
    expect(packageDocSchema.safeParse(bad).success).toBe(false);
  });

  it("a long video has no Short: only the normal description and thumbnail (ADR 0034)", () => {
    const long = {
      publication: pub,
      descriptionNormal: "a",
      credits: "c",
      thumbnails: { "16x9": "package/y.png" },
    };
    expect(packageDocSchema.safeParse(long).success).toBe(true);
    expect(packageDocSchema.safeParse({ ...long, thumbnails: {} }).success).toBe(false);
    // The script's chapters: a long video can have 3.
    const three = { ...long, publication: { ...pub, chapters: pub.chapters.slice(0, 3) } };
    expect(packageDocSchema.safeParse(three).success).toBe(true);
  });

  it("only a Short: only its description and thumbnail (ADR 0039)", () => {
    const short = {
      publication: { ...pub, chapters: [] },
      descriptionShort: "b",
      credits: "c",
      thumbnails: { "9x16": "package/x.png" },
    };
    expect(packageDocSchema.safeParse(short).success).toBe(true);
  });
});
