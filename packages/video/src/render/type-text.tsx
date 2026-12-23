import type { CSSProperties, ReactNode } from "react";
import { lettersIn } from "../camera/motion";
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

/** A line in its block: the words and letters before it, and whether it is the title's last one. */
export type PlacedLine = TypeLine & { index: number; letter: number; last: boolean };

/**
 * The lines of a block, centered. `children` draws what is inside each.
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
  children?: (line: PlacedLine) => ReactNode;
}) {
  let words = 0;
  let letters = 0;
  const lastTitle = block.lines.findLastIndex((line) => line.part === "title");
  const lines = block.lines.map((line, i): PlacedLine => {
    const index = words;
    const letter = letters;
    letters += lettersIn(line.text);
    words += line.text.split(" ").length;
    return { ...line, index, letter, last: i === lastTitle };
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
            {children ? children(line) : line.text}
          </div>
        ))}
      </div>
    );
  });
}
