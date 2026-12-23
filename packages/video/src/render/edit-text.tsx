import "./edit-fonts";
import { createContext, useContext, useEffect, useState } from "react";
import { getRemotionEnvironment, useCurrentFrame, useDelayRender, useVideoConfig } from "remotion";
import {
  CAPTION_FONT_SIZE,
  captionAt,
  type EditCaptionGroup,
  type EditCaptions,
  type EditVoiceSpoken,
} from "../edits/voice";

// What the texts of an edit share, by takes or on camera (ADR 0037): the brand's type, the scale and
// the word-by-word captions.

const FONT = "'Hanken Grotesk Variable', sans-serif";

/** The brand's heading type as the edit gets it (CSS family and weight); null: Hanken Grotesk. */
export type EditFont = { family: string; weight: number } | null;

/** La tipografía de los textos: la de la marca (nunca más fina que 700, sobre video) o Hanken. */
export type Look = { family: string; weight: number; italic?: boolean };
export const LookContext = createContext<Look>({ family: FONT, weight: 900 });
export const useLook = () => useContext(LookContext);

export function lookOf(font: EditFont): Look {
  if (!font) return { family: FONT, weight: 900 };
  return { family: `'${font.family}', ${FONT}`, weight: Math.max(700, font.weight) };
}

/**
 * En el render, espera a que la tipografía de la marca esté cargada antes de sacar cada cuadro. En
 * el reproductor no espera (carga sola; a lo sumo se ve un instante la de reemplazo).
 */
type FontLoader = { load(font: string): Promise<unknown> };

function useFontReady(look: Look) {
  const { delayRender, continueRender } = useDelayRender();
  const [handle] = useState(() =>
    getRemotionEnvironment().isRendering ? delayRender("Brand font") : null,
  );
  const style = look.italic ? "italic" : "normal";
  useEffect(() => {
    if (handle === null) return;
    const done = () => continueRender(handle);
    // The package has no DOM types: the composition only ever runs in a browser (Chrome or the panel).
    const fonts = (globalThis as { document?: { fonts?: FontLoader } }).document?.fonts;
    if (fonts) fonts.load(`${style} ${look.weight} 40px ${look.family}`).then(done, done);
    else done();
  }, [handle, style, look.family, look.weight, continueRender]);
}

export function FontGate({ look }: { look: Look }) {
  useFontReady(look);
  return null;
}

/** El amarillo de cuando la edición no tiene marca. */
export const WARM = "#ffc857";
export const SHADOW = "0 4px 32px rgba(0,0,0,0.8), 0 2px 8px rgba(0,0,0,0.75)";

/** La escala de los textos: 1 en un lado corto de 1080 px (los dos formatos). */
export function useUnit() {
  const { width, height } = useVideoConfig();
  return Math.min(width, height) / 1080;
}

/** La luz de un color `#rrggbb`, de 0 (negro) a 1 (blanco); null si no es un color. */
function luminance(hex: string): number | null {
  const n = Number.parseInt(hex.slice(1, 7), 16);
  if (!/^#[0-9a-f]{6}$/i.test(hex) || Number.isNaN(n)) return null;
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((c) => {
    const v = c / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** Negro o blanco, lo que se lea mejor sobre un color `#rrggbb`. */
export const readableOn = (hex: string): string =>
  (luminance(hex) ?? 1) > 0.4 ? "#1c1a16" : "#ffffff";

/** Un color tan oscuro que un borde negro no lo despega del fondo. */
export const isDark = (hex: string): boolean => (luminance(hex) ?? 1) < 0.1;

/** How much bigger the strong word of a phrase is (C3). */
const STRONG_SCALE = 1.3;
/** How much smaller the captions are in the sober style (C9). */
const PLAIN_SCALE = 0.8;

/**
 * Subtítulos palabra por palabra, como en la prueba de la casa: grupos de hasta 3 palabras, blancos
 * con sombra, y la que se está diciendo en el color de la marca. La palabra fuerte (videos a
 * cámara) va sola, más grande y en una caja del color de la marca.
 */
export function Captions<W extends EditVoiceSpoken & { strong?: boolean }>({
  groups,
  settings,
  accent,
  plain = false,
}: {
  groups: readonly EditCaptionGroup<W>[];
  settings: EditCaptions;
  accent: string;
  /** Small and white, without the word being said in color (the sober style, C9). */
  plain?: boolean;
}) {
  const look = useLook();
  const frame = useCurrentFrame();
  const { fps, width, height } = useVideoConfig();
  const unit = useUnit();
  const t = frame / fps;
  const group = captionAt(groups, t);
  if (!group) return null;
  const size = CAPTION_FONT_SIZE[settings.size] * unit * (plain ? PLAIN_SCALE : 1);
  return (
    <div
      style={{
        position: "absolute",
        left: width * 0.06,
        right: width * 0.06,
        top: settings.y * height,
        transform: "translateY(-50%)",
        display: "flex",
        justifyContent: "center",
        flexWrap: "wrap",
        gap: plain ? "0 0.26em" : `0 ${20 * unit}px`,
        fontFamily: look.family,
        // The brand's type comes in one weight.
        fontWeight: plain && look.family === FONT ? 700 : look.weight,
        fontSize: size,
        lineHeight: 1.15,
        textAlign: "center",
        textShadow: SHADOW,
      }}
    >
      {group.words.map((w) =>
        w.strong ? (
          <span
            key={`${w.start}-${w.word}`}
            style={{
              fontSize: size * STRONG_SCALE,
              color: readableOn(accent),
              background: accent,
              padding: `${4 * unit}px ${22 * unit}px`,
              borderRadius: 14 * unit,
              textShadow: "none",
              boxShadow: "0 6px 28px rgba(0,0,0,0.45)",
            }}
          >
            {w.word}
          </span>
        ) : (
          <span
            key={`${w.start}-${w.word}`}
            style={{ color: !plain && t >= w.start && t < w.end + 0.08 ? accent : "white" }}
          >
            {w.word}
          </span>
        ),
      )}
    </div>
  );
}
