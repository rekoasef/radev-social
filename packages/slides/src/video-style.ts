import { fonts } from "./fonts/registry";
import { parseTheme } from "./presets/registry";

// What a video edit takes from its brand's theme (ADR 0037, rule 6): the accent for labels and the
// end card's button, the titles' typeface and the logo. Here because themes live here: the panel's
// player and the video-worker's render read the same.

export type BrandVideoStyle = {
  /** The accent (`#rrggbb`); null: the neutral yellow. */
  accent: string | null;
  /** The titles' typeface (CSS family and weight); null: Hanken Grotesk. */
  font: { family: string; weight: number } | null;
  /** The brand's logo (a path in MEDIA_DIR), used when the edit has no logo of its own. */
  logo: string | null;
};

export function brandVideoStyle(
  brand: {
    stylePreset: string;
    themeTokens: Record<string, unknown>;
    assets?: readonly { id: string; role: string; path: string }[];
  } | null,
): BrandVideoStyle {
  const none = { accent: null, font: null, logo: null };
  if (!brand) return none;
  const parsed = parseTheme(brand.stylePreset, brand.themeTokens);
  const logos = (brand.assets ?? []).filter((a) => a.role === "logo");
  const logo =
    (parsed.ok ? logos.find((a) => a.id === parsed.theme.tokens.logoAsset) : null) ?? logos[0];
  if (!parsed.ok) return { ...none, logo: logo?.path ?? null };
  const { colors, fonts: chosen } = parsed.theme.tokens;
  return {
    accent: colors.accent,
    font: { family: fonts[chosen.display.family].cssFamily, weight: chosen.display.weight },
    logo: logo?.path ?? null,
  };
}
