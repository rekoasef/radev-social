import { type CSSProperties, Fragment, type ReactNode } from "react";
import { Easing, interpolate, spring, useVideoConfig } from "remotion";
import { byLetter, type CameraMotion, MARK_FRAMES } from "../camera/motion";
import { readableOn } from "./edit-text";

// How the texts come in (ADR 0048): word by word, letter by letter, or marked once they are there.

const clamp = { extrapolateLeft: "clamp", extrapolateRight: "clamp" } as const;

/** The bar where the next letter goes, blinking. */
function Cursor({ frame }: { frame: number }) {
  return (
    <span
      style={{
        position: "absolute",
        left: "104%",
        bottom: "0.27em",
        width: "0.07em",
        height: "0.78em",
        background: "currentColor",
        opacity: Math.floor(frame / 8) % 2 ? 0 : 1,
      }}
    />
  );
}

/**
 * A line of a text that comes in. `frame`: since the text starts; `letter`, how many of its letters
 * come before this line, out of `letters`; `word`: how each word comes in when it goes by words.
 */
export function MovingLine({
  text,
  motion,
  frame,
  letter,
  letters,
  pace,
  word = () => ({}),
}: {
  text: string;
  motion: CameraMotion;
  frame: number;
  letter: number;
  letters: number;
  pace: number;
  word?: (index: number) => CSSProperties;
}) {
  const { fps } = useVideoConfig();
  let next = letter;
  return text.split(" ").map((part, i) => {
    const first = next;
    next += [...part].length;
    return (
      // biome-ignore lint/suspicious/noArrayIndexKey: the words never change place
      <Fragment key={i}>
        {i > 0 ? " " : null}
        <span
          style={{
            display: "inline-block",
            whiteSpace: "nowrap",
            ...(byLetter(motion) ? {} : word(i)),
          }}
        >
          {byLetter(motion)
            ? [...part].map((character, j) => {
                const at = (first + j) * pace;
                if (motion === "typewriter") {
                  const last = first + j === letters - 1;
                  const here = frame >= at && (last || frame < at + pace);
                  return (
                    <span
                      // biome-ignore lint/suspicious/noArrayIndexKey: nor the letters
                      key={j}
                      style={{ position: "relative", opacity: frame >= at ? 1 : 0 }}
                    >
                      {character}
                      {here ? <Cursor frame={last ? frame - at : 0} /> : null}
                    </span>
                  );
                }
                const p = spring({
                  frame: frame - at,
                  fps,
                  config: { damping: 13, stiffness: 220 },
                });
                return (
                  <span
                    // biome-ignore lint/suspicious/noArrayIndexKey: nor the letters
                    key={j}
                    style={{
                      display: "inline-block",
                      opacity: Math.min(1, p * 2),
                      transform: `translateY(${(1 - p) * 0.55}em) rotate(${(1 - p) * 10}deg)`,
                    }}
                  >
                    {character}
                  </span>
                );
              })
            : part}
        </span>
      </Fragment>
    );
  });
}

/** Something underlined by hand or gone over with a marker, from the frame `at` on. */
export function Marked({
  motion,
  frame,
  at,
  color,
  children,
}: {
  motion: CameraMotion;
  frame: number;
  at: number;
  color: string;
  children: ReactNode;
}) {
  if (motion !== "underline" && motion !== "highlight") return children;
  const p = interpolate(frame, [at, at + MARK_FRAMES], [0, 1], {
    ...clamp,
    easing: Easing.inOut(Easing.quad),
  });
  const reveal = `inset(-20% ${(1 - p) * 100}% -20% 0)`;
  const over = motion === "highlight" && p > 0.5;
  return (
    <span
      style={{
        position: "relative",
        display: "inline-block",
        isolation: "isolate",
        ...(over ? { color: readableOn(color), textShadow: "none", WebkitTextStrokeWidth: 0 } : {}),
      }}
    >
      {motion === "highlight" ? (
        <span
          style={{
            position: "absolute",
            inset: "0.04em -0.14em",
            zIndex: -1,
            background: color,
            transform: "skewX(-6deg)",
            clipPath: reveal,
          }}
        />
      ) : (
        <svg
          viewBox="0 0 100 10"
          preserveAspectRatio="none"
          aria-hidden="true"
          style={{
            position: "absolute",
            left: "-2%",
            width: "104%",
            bottom: "-0.14em",
            height: "0.3em",
            zIndex: -1,
            clipPath: reveal,
          }}
        >
          {/* A stroke of a brush: thin where it starts, thick, and thin again. */}
          <path d="M0 6 C 25 1, 65 0, 100 2 C 74 5, 38 7, 2 10 Z" fill={color} />
        </svg>
      )}
      {children}
    </span>
  );
}
