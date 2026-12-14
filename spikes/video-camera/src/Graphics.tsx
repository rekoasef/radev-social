import type { ReactNode } from "react";
import {
  AbsoluteFill,
  Easing,
  Img,
  interpolate,
  spring,
  staticFile,
  useCurrentFrame,
  useVideoConfig,
} from "remotion";

// The animated graphics of an on-camera video: steps ticked as they are named, two things side by
// side, a circle drawn by hand and the brand's closing. All of them move with the frame (never with
// a clock, as Framer Motion does): the render draws each frame on its own.

const FONT = "'Hanken Grotesk Variable', sans-serif";
const INK = "#0d0d0d";
const YELLOW = "#ffd23f";
const clamp = { extrapolateLeft: "clamp", extrapolateRight: "clamp" } as const;

export type Steps = { from: number; to: number; items: { text: string; at: number }[] };
export type Compare = {
  from: number;
  to: number;
  cards: { text: string; at: number; image: string | null }[];
  /** When the sign between the two lands. */
  versusAt: number | null;
};
/** Corners of what is circled, frame by frame of its clip. */
export type Mark = {
  at: number;
  track: { frame: number; box: [number, number, number, number] }[];
};
export type Logo = { viewBox: [number, number, number, number]; mark: string; letters: string[] };
export type Closing = { from: number; frames: number; text: string; logo: Logo | null };

function useSpring(at: number, damping = 14, stiffness = 200) {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  return spring({ frame: frame - at, fps, config: { damping, stiffness } });
}

/** A line that draws itself; `length` is longer than any of ours. */
function Draw({ d, p, width, color }: { d: string; p: number; width: number; color: string }) {
  return (
    <path
      d={d}
      pathLength={1}
      strokeDasharray="1 2"
      strokeDashoffset={1 - p}
      fill="none"
      stroke={color}
      strokeWidth={width}
      strokeLinecap="round"
      strokeLinejoin="round"
      opacity={p > 0.01 ? 1 : 0}
    />
  );
}

function Step({
  text,
  at,
  last,
  accent,
}: {
  text: string;
  at: number;
  last: boolean;
  accent: string;
}) {
  const frame = useCurrentFrame();
  const p = useSpring(at);
  const tick = interpolate(frame, [at + 5, at + 13], [0, 1], {
    ...clamp,
    easing: Easing.out(Easing.quad),
  });
  if (frame < at) return null;
  // The one being named is bigger; the ones before stay, smaller.
  return (
    <div
      style={{
        display: "flex",
        alignItems: "center",
        gap: 20,
        padding: "9px 30px 11px 12px",
        borderRadius: 20,
        background: last ? INK : "rgba(13,13,13,.72)",
        color: last ? "white" : "rgba(255,255,255,.82)",
        fontSize: last ? 62 : 48,
        transform: `translateX(${(1 - p) * -520}px)`,
      }}
    >
      <svg width={last ? 66 : 52} height={last ? 66 : 52} viewBox="0 0 60 60" aria-hidden="true">
        <rect x={3} y={3} width={54} height={54} rx={15} fill={accent} />
        <Draw d="M16 31 L26 42 L45 19" p={tick} width={8} color="white" />
      </svg>
      {text}
    </div>
  );
}

export function StepList({ items, to, accent }: Steps & { accent: string }) {
  const frame = useCurrentFrame();
  const out = interpolate(frame, [to - 8, to], [0, 1], {
    ...clamp,
    easing: Easing.in(Easing.quad),
  });
  const current = items.findLastIndex((item) => item.at <= frame);
  return (
    <div
      style={{
        position: "absolute",
        left: 56,
        top: 210,
        display: "flex",
        flexDirection: "column",
        alignItems: "flex-start",
        gap: 12,
        fontFamily: FONT,
        fontWeight: 850,
        letterSpacing: "-0.02em",
        transform: `translateX(${-760 * out}px)`,
      }}
    >
      {items.map((item, i) => (
        <Step key={item.at} {...item} last={i === current} accent={accent} />
      ))}
    </div>
  );
}

function Card({
  text,
  at,
  image,
  side,
  accent,
}: Compare["cards"][number] & { side: -1 | 1; accent: string }) {
  const p = useSpring(at, 13, 170);
  const frame = useCurrentFrame();
  if (frame < at) return null;
  return (
    <div
      style={{
        position: "absolute",
        top: 0,
        left: side < 0 ? 0 : undefined,
        right: side > 0 ? 0 : undefined,
        width: 440,
        borderRadius: 30,
        overflow: "hidden",
        border: "10px solid white",
        background: "white",
        boxShadow: "0 18px 50px rgba(0,0,0,.45)",
        transform: `translateX(${side * (1 - p) * 640}px) rotate(${side * (3 + (1 - p) * 14)}deg)`,
      }}
    >
      {image ? (
        <Img
          src={staticFile(image)}
          style={{ display: "block", width: "100%", height: 290, objectFit: "cover" }}
        />
      ) : null}
      <div
        style={{
          padding: "8px 0 12px",
          textAlign: "center",
          background: side < 0 ? INK : accent,
          color: "white",
          fontSize: 54,
        }}
      >
        {text}
      </div>
    </div>
  );
}

export function CompareCards({ cards, versusAt, to, accent }: Compare & { accent: string }) {
  const frame = useCurrentFrame();
  const out = interpolate(frame, [to - 7, to], [0, 1], {
    ...clamp,
    easing: Easing.in(Easing.quad),
  });
  const versus = useSpring(versusAt ?? 0, 10, 240);
  const [a, b] = cards;
  return (
    <div
      style={{
        position: "absolute",
        left: 70,
        right: 70,
        top: 190,
        height: 400,
        fontFamily: FONT,
        fontWeight: 900,
        letterSpacing: "-0.02em",
        transform: `translateY(${-700 * out}px)`,
      }}
    >
      {a ? <Card {...a} side={-1} accent={accent} /> : null}
      {b ? <Card {...b} side={1} accent={accent} /> : null}
      {versusAt !== null && frame >= versusAt ? (
        <div
          style={{
            position: "absolute",
            left: "50%",
            top: 120,
            width: 150,
            height: 150,
            marginLeft: -75,
            borderRadius: 75,
            background: YELLOW,
            color: INK,
            fontSize: 118,
            lineHeight: "138px",
            textAlign: "center",
            boxShadow: "0 10px 30px rgba(0,0,0,.45)",
            transform: `scale(${versus}) rotate(${(1 - versus) * -120}deg)`,
          }}
        >
          ≠
        </div>
      ) : null}
    </div>
  );
}

/** A circle as if drawn with a marker: it follows what it circles and closes past its start. */
export function HandCircle({ at, track }: Mark) {
  const frame = useCurrentFrame();
  const first = track[0];
  if (!first || frame < at) return null;
  const frames = track.map((t) => t.frame);
  const side = (i: 0 | 1 | 2 | 3) =>
    track.length > 1
      ? interpolate(
          frame,
          frames,
          track.map((t) => t.box[i]),
          clamp,
        )
      : first.box[i];
  const [x0, y0, x1, y1] = [side(0), side(1), side(2), side(3)];
  const w = (x1 - x0) / 2 + 75;
  const h = (y1 - y0) / 2 + 70;
  const p = interpolate(frame, [at, at + 11], [0, 1], {
    ...clamp,
    easing: Easing.inOut(Easing.quad),
  });
  // Turning a little more than once, each turn a bit off the other: nobody draws a perfect one.
  const points = Array.from({ length: 49 }, (_, i) => {
    const turn = (i / 48) * 1.13;
    const angle = -2.3 + turn * Math.PI * 2;
    const off = 1 + 0.07 * turn + 0.025 * Math.sin(angle * 3 + 1);
    return `${(Math.cos(angle) * w * off).toFixed(1)} ${(Math.sin(angle) * h * off).toFixed(1)}`;
  });
  const d = `M${points.join("L")}`;
  return (
    <svg
      viewBox="0 0 1080 1920"
      style={{ position: "absolute", inset: 0, overflow: "visible" }}
      aria-hidden="true"
    >
      <g transform={`translate(${(x0 + x1) / 2} ${(y0 + y1) / 2}) rotate(-6)`}>
        <Draw d={d} p={p} width={22} color="rgba(0,0,0,.35)" />
        <Draw d={d} p={p} width={14} color={YELLOW} />
      </g>
    </svg>
  );
}

/** The brand: two sheets sweep the screen, the star flies in with its tail and the name lands. */
export function ClosingCard({ text, logo, accent }: Closing & { accent: string }) {
  const frame = useCurrentFrame();
  const { fps, width } = useVideoConfig();
  const sheet = (at: number) =>
    interpolate(frame, [at, at + 9], [-1.35, 0], { ...clamp, easing: Easing.out(Easing.cubic) });
  const fly = spring({ frame: frame - 9, fps, config: { damping: 16, stiffness: 130 } });
  const drift = 1 + 0.025 * Math.max(0, (frame - 20) / fps);
  const layer = (at: number, color: string, children?: ReactNode) => (
    <AbsoluteFill
      style={{
        transform: `translateX(${sheet(at) * width}px)`,
        background: color,
        overflow: "visible",
      }}
    >
      <div
        style={{
          position: "absolute",
          top: 0,
          bottom: 0,
          right: -260,
          width: 520,
          background: color,
          transform: "skewX(-12deg)",
        }}
      />
      {children}
    </AbsoluteFill>
  );
  return (
    <AbsoluteFill style={{ overflow: "hidden" }}>
      {layer(0, accent)}
      {layer(4, INK)}
      <AbsoluteFill
        style={{
          alignItems: "center",
          justifyContent: "center",
          gap: 70,
          transform: `scale(${drift})`,
          opacity: frame < 9 ? 0 : 1,
        }}
      >
        {logo ? (
          <svg viewBox={logo.viewBox.join(" ")} style={{ width: 860, overflow: "visible" }}>
            <title>Logo</title>
            <path
              d={logo.mark}
              fill={accent}
              transform={`translate(${(1 - fly) * 3400} ${(1 - fly) * -620})`}
            />
            {logo.letters.map((d, i) => {
              const p = spring({
                frame: frame - 17 - i * 2,
                fps,
                config: { damping: 11, stiffness: 230 },
              });
              return (
                <path
                  // biome-ignore lint/suspicious/noArrayIndexKey: the letters never change place
                  key={i}
                  d={d}
                  fill="white"
                  fillRule="evenodd"
                  opacity={Math.min(1, p * 2)}
                  transform={`translate(${(1 - p) * -60} ${(1 - p) * 240})`}
                />
              );
            })}
          </svg>
        ) : null}
        <div
          style={{
            display: "flex",
            flexWrap: "wrap",
            justifyContent: "center",
            gap: "0 18px",
            maxWidth: 960,
            fontFamily: FONT,
            fontWeight: 750,
            fontSize: 70,
            lineHeight: 1.15,
            letterSpacing: "-0.02em",
            color: "white",
          }}
        >
          {text.split(" ").map((word, i) => {
            const p = spring({
              frame: frame - 30 - i * 2,
              fps,
              config: { damping: 15, stiffness: 190 },
            });
            return (
              <span
                // biome-ignore lint/suspicious/noArrayIndexKey: the words never change place
                key={i}
                style={{ opacity: p, transform: `translateY(${(1 - p) * 34}px)` }}
              >
                {word}
              </span>
            );
          })}
        </div>
      </AbsoluteFill>
    </AbsoluteFill>
  );
}
