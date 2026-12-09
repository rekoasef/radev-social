import { describe, expect, it } from "vitest";
import { brandVideoStyle } from "./video-style";

describe("the brand's style", () => {
  it("takes the accent, the titles' typeface and the logo from the theme", () => {
    const style = brandVideoStyle({
      stylePreset: "bold",
      themeTokens: {
        colors: { accent: "#ff0055" },
        fonts: { display: { family: "Fraunces", weight: 600 } },
        logoAsset: "7f9c1a52-1f0e-4c43-9d0a-2b6a1c3e4f50",
      },
      assets: [
        { id: "a0", role: "logo", path: "b/otro.png" },
        { id: "7f9c1a52-1f0e-4c43-9d0a-2b6a1c3e4f50", role: "logo", path: "b/logo.png" },
      ],
    });
    expect(style).toEqual({
      accent: "#ff0055",
      font: { family: "Fraunces Variable", weight: 600 },
      logo: "b/logo.png",
    });
  });

  it("without a logo chosen in the theme, the brand's first logo", () => {
    const style = brandVideoStyle({
      stylePreset: "bold",
      themeTokens: {},
      assets: [
        { id: "h", role: "hero", path: "b/hero.png" },
        { id: "l", role: "logo", path: "b/logo.png" },
      ],
    });
    expect(style.logo).toBe("b/logo.png");
  });

  it("without a brand, the neutral style", () => {
    const none = { accent: null, font: null, logo: null };
    expect(brandVideoStyle(null)).toEqual(none);
    expect(brandVideoStyle({ stylePreset: "nope", themeTokens: {} })).toEqual(none);
  });
});
