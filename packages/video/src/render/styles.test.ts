import { DEFAULT_VIDEO_STYLE, STYLE_LABELS, VIDEO_STYLES } from "@radev/core";
import { describe, expect, it } from "vitest";
import { STYLE_LOOKS, styleLook } from "./styles";

describe("styles (ADR 0040)", () => {
  it("has a look and a label for every style", () => {
    expect(Object.keys(STYLE_LOOKS).sort()).toEqual([...VIDEO_STYLES].sort());
    for (const style of VIDEO_STYLES) expect(STYLE_LABELS[style]).toBeTruthy();
  });

  it("uses Archivo without a style, as every video before ADR 0040", () => {
    expect(DEFAULT_VIDEO_STYLE).toBe("archivo");
    expect(styleLook(undefined)).toBe(STYLE_LOOKS.archivo);
  });

  it("keeps Archivo as the videos already made look", () => {
    const { archivo } = STYLE_LOOKS;
    expect(archivo.photo.filter).toBe("sepia(0.18) contrast(1.05) brightness(0.92)");
    expect(archivo.entrance).toBe("fade");
    expect(archivo.motion).toBe("smooth");
    expect(archivo.captions.mode).toBe("karaoke");
    expect(archivo.panel.shape).toBe("card");
  });

  it("makes each new style differ from Archivo in the five things it changes", () => {
    const base = STYLE_LOOKS.archivo;
    for (const style of VIDEO_STYLES.filter((s) => s !== "archivo")) {
      const look = STYLE_LOOKS[style];
      expect(look.photo.filter).not.toBe(base.photo.filter);
      expect([look.entrance, look.motion]).not.toEqual([base.entrance, base.motion]);
      expect(look.captions).not.toEqual(base.captions);
      expect(look.panel).not.toEqual(base.panel);
    }
  });
});
