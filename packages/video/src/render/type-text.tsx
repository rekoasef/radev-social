import type { CSSProperties, ReactNode } from "react";
import {
  faceWidth,
  type TypeBlock,
  type TypeFace,
  type TypeLine,
  type TypePair,
  tilted,
} from "../camera/type";

// The texts in two types (ADR 0047): each line in its own, one under the other.

export const faceFamily = (face: TypeFace) => `'${face.family}', sans-serif`;

export const faceStyle = (face: TypeFace, size: number): CSSProperties => ({
  fontFamily: faceFamily(face),
  fontWeight: face.weight,
  fontStyle: face.italic ? "italic" : "normal",
  fontSize: size,
  lineHeight: face.line,
  letterSpacing: `${face.tracking ?? 0}em`,
  textTransform: face.upper ? "uppercase" : "none",
});

/**
 * The lines of a block, centered. `line` draws what is inside each; `index`, the word it starts
 * with, for the ones that come in word by word.
 */
export function TypeLines({
  block,
  pair,
  accent,
  title,
  second,
  children,
}: {
  block: TypeBlock;
  pair: TypePair;
  accent: string;
  /** What each part has on top of its type. */
  title?: CSSProperties;
  second?: CSSProperties;
  children?: (line: TypeLine, index: number) => ReactNode;
}) {
  let words = 0;
  const lines = block.lines.map((line) => {
    const index = words;
    words += line.text.split(" ").length;
    return { ...line, index };
  });
  // Each part is tilted as one: two lines tilted on their own would cross.
  const cut = lines.findIndex((line) => line.part !== lines[0]?.part);
  const parts = cut > 0 ? [lines.slice(0, cut), lines.slice(cut)] : [lines];
  return parts.map((part) => {
    const kind = part[0]?.part ?? "title";
    const face = pair[kind];
    return (
      <div
        key={kind}
        style={{
          whiteSpace: "nowrap",
          textAlign: "center",
          transform: face.tilt ? `rotate(${face.tilt}deg)` : undefined,
          // Half of what the tilt adds, above and below, as `typeBlock` counts it.
          padding: `${tilted(Math.max(...part.map((l) => faceWidth(l.text, face) * l.size)), face) / 2}px 0`,
          ...(kind === "second" && face.colored ? { color: accent } : {}),
          ...(kind === "title" ? title : second),
        }}
      >
        {part.map((line) => (
          <div key={line.index} style={faceStyle(face, line.size)}>
            {children ? children(line, line.index) : line.text}
          </div>
        ))}
      </div>
    );
  });
}
