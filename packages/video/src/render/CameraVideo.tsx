import type { EditFormat } from "@radev/core";
import { type CSSProperties, type ReactNode, useMemo } from "react";
import {
  AbsoluteFill,
  Audio,
  Easing,
  Freeze,
  Img,
  interpolate,
  OffthreadVideo,
  Sequence,
  spring,
  staticFile,
  useCurrentFrame,
  useVideoConfig,
} from "remotion";
import { accentMove, leakAt, SWEEP_BLUR } from "../camera/accents";
import { LABEL_LINE, labelBlock } from "../camera/labels";
import { coverDrift } from "../camera/mark";
import { CAMERA_EFFECTS_VOLUME, musicDuck } from "../camera/mix";
import {
  byLetter,
  type CameraMotion,
  closingSpeaks,
  letterPace,
  lettersIn,
  MARK_AT,
  SIGN_LANDS,
} from "../camera/motion";
import { movementAt } from "../camera/movements";
import { colorOn, PANEL_HEIGHT, panelDown, panelPlace } from "../camera/panel";
import { signParts } from "../camera/plan";
import {
  type CameraCardImage,
  type CameraCompareProps,
  type CameraLabelSpan,
  type CameraVideoProps,
  cameraVideoFrames,
  faceAt,
  panelMask,
  personAt,
} from "../camera/props";
import { type CoverEnter, cameraMove, zoomAt } from "../camera/shots";
import { SIGN } from "../camera/signs";
import { SPLIT, splitMove, splitZoom } from "../camera/split";
import { type CameraStyle, logoPlace } from "../camera/style";
import { type CameraTransitionCue, transitionMove } from "../camera/transitions";
import {
  BRAND_LINE,
  behindBlock,
  besideBlock,
  type CameraType,
  HOOK_LINE,
  HOOK_TOP,
  type HookSide,
  sideSize,
  signText,
  type TypeBlock,
  type TypePair,
  typeBlock,
  typePair,
} from "../camera/type";
import { EDIT_FPS, EDIT_SIZE, type EditFraming } from "../edits/framing";
import { captionGroups } from "../edits/voice";
import { CameraGraphic } from "./CameraGraphic";
import { FootageColor, useFootageStyle } from "./color";
import {
  Captions,
  FontGate,
  isDark,
  LookContext,
  lookOf,
  readableOn,
  SHADOW,
  useLook,
  useUnit,
  WARM,
} from "./edit-text";
import { Held } from "./held";
import { Marked, MovingLine } from "./motion-text";
import { CameraPanel, PANEL_OVER } from "./PanelScenes";
import { faceFamily, faceStyle, TypeLines } from "./type-text";

// An on-camera video (ADR 0037): the pieces of the talk that stayed, one after the other with their
// own sound, the camera closer or farther on each cut (C4a), the takes over them while the voice goes
// on, the captions word by word (C3), and the texts over it: the big one at the start, the signs and
// the end card with the logo (C4b). Music and sound come with C4c; the animated graphics, with C6
// (the steps ticked as they are named, C6a; two things side by side, C6b; a circle by hand, C6c).

export { cameraVideoFrames };

export const cameraVideoSize = (format: EditFormat) => EDIT_SIZE[format];

/** A file of the edit's folder; a URL (`/media/...`, or `blob:` made in the panel) as it is. */
const resolve = (base: string, path: string) =>
  /^(\/|blob:|data:)/.test(path) ? path : base ? `${base}${path}` : staticFile(path);

/** Fills the frame, or whole over a blurred copy of itself. */
function Framed({
  framing,
  x,
  media,
}: {
  framing: EditFraming;
  x: number;
  media: (style: CSSProperties, copy: boolean) => React.ReactNode;
}) {
  const footage = useFootageStyle();
  const fill: CSSProperties = footage({
    width: "100%",
    height: "100%",
    objectFit: "cover",
    objectPosition: `${x * 100}% 50%`,
  });
  if (framing === "cover") return <AbsoluteFill>{media(fill, false)}</AbsoluteFill>;
  return (
    <AbsoluteFill style={{ backgroundColor: "black" }}>
      <AbsoluteFill style={{ filter: "blur(40px) brightness(0.6)", transform: "scale(1.2)" }}>
        {media(fill, true)}
      </AbsoluteFill>
      <AbsoluteFill>{media({ ...fill, objectFit: "contain" }, false)}</AbsoluteFill>
    </AbsoluteFill>
  );
}

const clamp = { extrapolateLeft: "clamp", extrapolateRight: "clamp" } as const;

type CameraProps = Pick<
  CameraVideoProps,
  | "format"
  | "style"
  | "people"
  | "pieces"
  | "shots"
  | "accents"
  | "covers"
  | "transitions"
  | "movements"
  | "panel"
>;

/** How it gets to a strong word: sober, it glides without a bounce; energetic, all at once. */
const CAMERA_SPRING: Record<CameraStyle, { damping: number; stiffness: number }> = {
  lively: { damping: 17, stiffness: 190 },
  energetic: { damping: 15, stiffness: 380 },
  sober: { damping: 26, stiffness: 70 },
};

/** Where the camera is on this frame; null when it does not move (no face to follow). */
function useCamera(props: CameraProps) {
  const frame = useCurrentFrame();
  const { fps, width, height } = useVideoConfig();
  const face = faceAt(props, frame);
  if (!face || (props.shots.length === 0 && !props.panel)) return null;
  let shot = props.shots[0];
  for (const s of props.shots) if (s.at <= frame) shot = s;
  const arrive =
    shot?.soft === true
      ? spring({
          frame: frame - shot.at,
          fps,
          config: CAMERA_SPRING[props.style],
        })
      : 1;
  // The spring goes a bit past where it lands: never so far that the recording leaves an edge.
  const accent = accentMove(props.accents, frame);
  // In split screen the person goes on, on their part (C8), and the whole picture stays.
  const split = props.covers.some((c) => c.split && frame >= c.from && frame < c.from + c.frames);
  const going = split ? null : movementAt(props.movements ?? [], frame, { width, height });
  const zoom = Math.max(1, zoomAt(props.shots, frame, arrive) + accent.zoom + (going?.zoom ?? 0));
  const part = split ? SPLIT[props.format].person : { x: 0, y: 0, width: 1, height: 1 };
  const close = split ? splitZoom(zoom) : zoom;
  const move = split
    ? splitMove(face, close, { width, height }, part)
    : cameraMove(props.shots, frame, face, close, { width, height });
  // With the panel down the person goes under it (ADR 0054). The picture comes down with the panel,
  // never ahead of it: over it there is nothing.
  const down = panelDown(props.panel?.runs ?? [], frame);
  if (down <= 0) return { face, part, close, move, accent, going };
  const at = panelPlace(face, props.panel?.masks != null);
  const p = Math.min(1, down);
  const tall = PANEL_HEIGHT * height;
  const edge = Math.max(0, tall - (1 - down) * (tall + PANEL_OVER));
  return {
    face,
    part,
    accent,
    going,
    close: close + (at.zoom - close) * p,
    move: {
      x: move.x + (at.x * width - move.x) * p,
      y: Math.min(edge, move.y + (at.y * height - move.y) * p),
    },
  };
}

/**
 * The camera on the person (C4a): closer or farther on each cut, moving in on a strong word, and a
 * small push when it comes back from a filler take. Without a face (a recording that does not fill
 * the frame) it stays still.
 */
function Camera({ props, children }: { props: CameraProps; children: ReactNode }) {
  const frame = useCurrentFrame();
  const { width, height } = useVideoConfig();
  const camera = useCamera(props);
  if (!camera) return <AbsoluteFill>{children}</AbsoluteFill>;
  const { part, close, move, accent, going } = camera;
  const cues = props.transitions ?? [];
  const back =
    // A transition brings it back its own way.
    // And with the camera in the AI's hands, nothing moves it on its own.
    props.style === "sober" ||
    props.shots.some((s) => s.over !== undefined) ||
    cues.some((cue) => frame >= cue.at && frame < cue.at + 8)
      ? undefined
      : props.covers.find((c) => frame >= c.from + c.frames && frame < c.from + c.frames + 8);
  const land = back ? interpolate(frame - back.from - back.frames, [0, 8], [1.08, 1], clamp) : 1;
  return (
    <AbsoluteFill
      style={{
        transform: `translate(${accent.x * 100}%, ${accent.y * 100}%) scale(${land * accent.scale})${
          going
            ? ` translate(${going.x * 100}%, ${going.y * 100}%) rotate(${going.rotate}deg) scale(${going.scale})`
            : ""
        }`,
        filter: accent.blur > 0 ? "url(#sweep)" : undefined,
      }}
    >
      {accent.blur > 0 ? (
        <svg width="0" height="0" style={{ position: "absolute" }} aria-hidden="true">
          {/* Only sideways, as a camera that turns fast. */}
          <filter id="sweep" x="0" y="0" width="1" height="1">
            <feGaussianBlur stdDeviation={`${accent.blur * width * SWEEP_BLUR} 0`} />
          </filter>
        </svg>
      ) : null}
      <div
        style={{
          position: "absolute",
          left: part.x * width,
          top: part.y * height,
          width: part.width * width,
          height: part.height * height,
          overflow: "hidden",
        }}
      >
        <div
          style={{
            position: "absolute",
            left: 0,
            top: 0,
            width,
            height,
            transformOrigin: "0 0",
            transform: `translate(${move.x}px, ${move.y}px) scale(${close})`,
          }}
        >
          {children}
        </div>
      </div>
    </AbsoluteFill>
  );
}

/** The picture around a cut (ADR 0052): the person and the takes, under the texts. */
function Transitioned({
  cues,
  color,
  children,
}: {
  cues: readonly CameraTransitionCue[];
  color: string;
  children: ReactNode;
}) {
  const frame = useCurrentFrame();
  const { width, height } = useVideoConfig();
  const long = Math.max(width, height) / Math.min(width, height);
  const move = transitionMove(cues, frame, long);
  const blurred = move && (move.blur.x > 0 || move.blur.y > 0);
  const apart = (move?.apart ?? 0) * width;
  return (
    <AbsoluteFill>
      {blurred || apart > 0 ? (
        <svg width="0" height="0" style={{ position: "absolute" }} aria-hidden="true">
          <filter id="transition" x="0" y="0" width="1" height="1" colorInterpolationFilters="sRGB">
            {blurred ? (
              <feGaussianBlur stdDeviation={`${move.blur.x * width} ${move.blur.y * width}`} />
            ) : (
              <>
                <feColorMatrix
                  in="SourceGraphic"
                  values="1 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 1 0"
                  result="red"
                />
                <feOffset in="red" dx={-apart} dy="0" result="redAway" />
                <feColorMatrix
                  in="SourceGraphic"
                  values="0 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0 0 0 1 0"
                  result="rest"
                />
                <feOffset in="rest" dx={apart} dy="0" result="restAway" />
                <feBlend in="redAway" in2="restAway" mode="screen" />
              </>
            )}
          </filter>
        </svg>
      ) : null}
      <AbsoluteFill
        style={
          move
            ? {
                transform: `translate(${move.x * 100}%, ${move.y * 100}%) rotate(${move.rotate}deg) scale(${move.scale})`,
                filter: blurred || apart > 0 ? "url(#transition)" : undefined,
              }
            : undefined
        }
      >
        {children}
      </AbsoluteFill>
      {move && move.light > 0 ? (
        <AbsoluteFill style={{ background: "white", opacity: move.light }} />
      ) : null}
      {move?.band ? (
        // Leaning, so it is wider than the frame: at the change it still covers all of it.
        <div
          style={{
            position: "absolute",
            top: 0,
            bottom: 0,
            left: `${-20 + move.band.from * 140}%`,
            width: `${(move.band.to - move.band.from) * 140}%`,
            background: color,
            borderLeft: `${width * 0.03}px solid white`,
            borderRight: `${width * 0.03}px solid white`,
            transform: "skewX(-6deg)",
          }}
        />
      ) : null}
    </AbsoluteFill>
  );
}

/** The logo beside the face (C9): it follows the camera, so it stays next to the person. */
function SideLogo({ props }: { props: CameraVideoProps }) {
  const frame = useCurrentFrame();
  const { width, height } = useVideoConfig();
  const camera = useCamera(props);
  const logo = props.sideLogo;
  if (!logo || !camera || frame < logo.from || frame >= logo.from + logo.frames) return null;
  const { face, close, move } = camera;
  const place = logoPlace(
    { x: face.x * width * close + move.x, y: face.y * height * close + move.y },
    close,
    logo.side,
    { width, height },
  );
  const since = frame - logo.from;
  const come = interpolate(since, [0, 8], [0, 1], { ...clamp, easing: Easing.out(Easing.cubic) });
  const leave = interpolate(since, [logo.frames - 6, logo.frames], [1, 0], clamp);
  const from = logo.side === "right" ? -1 : 1;
  return (
    <Img
      src={resolve(props.base, logo.src)}
      style={{
        position: "absolute",
        ...place,
        objectFit: "contain",
        objectPosition: logo.side === "right" ? "0% 50%" : "100% 50%",
        opacity: come * leave,
        transform: `translateX(${from * (1 - come) * place.width * 0.12}px)`,
        filter: "drop-shadow(0 2px 8px rgba(0,0,0,0.35))",
      }}
    />
  );
}

/** The warm light that crosses the frame coming back from a take (ADR 0049). */
function LightLeak({ accents }: { accents: CameraVideoProps["accents"] }) {
  const leak = leakAt(accents, useCurrentFrame());
  if (!leak) return null;
  const at = `${-10 + leak.x * 120}%`;
  return (
    <AbsoluteFill
      style={{
        opacity: leak.strength * 0.85,
        mixBlendMode: "screen",
        background: `radial-gradient(ellipse 75% 95% at ${at} 35%, #fff1cf 0%, #ffb14a 28%, rgba(255,92,30,.55) 52%, rgba(255,60,20,0) 78%)`,
      }}
    />
  );
}

/** Where a take is seen: over all the frame, or on its part of a split screen (C8). */
function TakePart({
  split,
  format,
  children,
}: {
  split: boolean;
  format: EditFormat;
  children: ReactNode;
}) {
  if (!split) return children;
  const { x, y, width, height } = SPLIT[format].take;
  const percent = (n: number) => `${n * 100}%`;
  return (
    <div
      style={{
        position: "absolute",
        left: percent(x),
        top: percent(y),
        width: percent(width),
        height: percent(height),
        overflow: "hidden",
      }}
    >
      {children}
    </div>
  );
}

/** A filler take coming in: from the side after the person, a small zoom or a flash after another. */
function Entering({
  enter,
  frames,
  children,
}: {
  enter: CoverEnter;
  frames: number;
  children: ReactNode;
}) {
  const frame = useCurrentFrame();
  const { width } = useVideoConfig();
  if (enter === "none") return <AbsoluteFill>{children}</AbsoluteFill>;
  const p =
    enter === "cut"
      ? 1
      : interpolate(frame, [0, 7], [0, 1], { ...clamp, easing: Easing.out(Easing.cubic) });
  const drift = coverDrift(frame, frames);
  const scale = drift * (enter === "whip" ? 1 : 1 + (1 - p) * 0.16);
  return (
    <AbsoluteFill
      style={{
        transform: `translateX(${enter === "whip" ? (1 - p) * width : 0}px) scale(${scale})`,
        filter: `blur(${(1 - p) * (enter === "whip" ? 14 : 6)}px)`,
      }}
    >
      {children}
      {enter === "flash" ? (
        <AbsoluteFill
          style={{ background: "white", opacity: interpolate(frame, [0, 6], [0.75, 0], clamp) }}
        />
      ) : null}
    </AbsoluteFill>
  );
}

/** Dark, almost black: the end card and the signs' label. */
const INK = "#0d0d0d";
/** A thick dark edge around the big letters, so they read over any image. */
const outline = (unit: number) =>
  ({ WebkitTextStroke: `${14 * unit}px ${INK}`, paintOrder: "stroke fill" }) as const;

/** The big text at the start: word by word, jumping in, and fading out. */
function Hook({
  text,
  frames,
  accent,
  motion,
  side,
}: {
  text: string;
  frames: number;
  accent: string;
  motion: CameraMotion;
  side: HookSide | null;
}) {
  const frame = useCurrentFrame();
  const { fps, height, width } = useVideoConfig();
  const look = useLook();
  const unit = useUnit();
  const words = text.split(" ");
  const out = interpolate(frame, [frames - 7, frames], [1, 0], clamp);
  return (
    <div
      style={{
        ...(side
          ? sideBox(side)
          : { position: "absolute", left: 70 * unit, right: 70 * unit, top: height * 0.13 }),
        display: "flex",
        flexWrap: "wrap",
        justifyContent: "center",
        gap: `0 ${26 * unit}px`,
        fontFamily: look.family,
        fontWeight: look.weight,
        // Beside the person, as big as it fits.
        fontSize: side ? sideSize(text, side, { width, height }, 132 * unit) : 132 * unit,
        lineHeight: HOOK_LINE,
        letterSpacing: "-0.03em",
        textTransform: "uppercase",
        textAlign: "center",
        color: "white",
        opacity: out,
        ...outline(unit),
      }}
    >
      {words.map((word, i) => {
        const p = spring({ frame: frame - i * 3, fps, config: { damping: 12, stiffness: 210 } });
        const line = (
          <MovingLine
            {...moving(text, motion, frames)}
            text={word}
            frame={frame}
            letter={lettersIn(words.slice(0, i).join(""))}
            word={() => ({ transform: `translateY(${(1 - p) * 70 * unit}px) scale(${p})` })}
          />
        );
        return (
          // biome-ignore lint/suspicious/noArrayIndexKey: the words never change place
          <span key={i}>
            {i === words.length - 1 ? (
              <Marked motion={motion} frame={frame} at={MARK_AT} color={accent}>
                {line}
              </Marked>
            ) : (
              line
            )}
          </span>
        );
      })}
    </div>
  );
}

/** The strip beside the person, with what goes in it at the middle of its height. */
const sideBox = (side: HookSide): CSSProperties => ({
  position: "absolute",
  left: `${side.left * 100}%`,
  width: `${side.width * 100}%`,
  top: "46%",
  // Apart from `transform`: the words use it to come in.
  translate: "0 -50%",
});

/** The text at the start in two types (ADR 0047): the title jumps in and the rest rises under it. */
function PairHook({
  block,
  pair,
  frames,
  accent,
  motion,
  side,
}: {
  side: HookSide | null;
  motion: CameraMotion;
  block: TypeBlock;
  pair: TypePair;
  frames: number;
  accent: string;
}) {
  const frame = useCurrentFrame();
  const { fps, height } = useVideoConfig();
  const unit = useUnit();
  const out = interpolate(frame, [frames - 7, frames], [1, 0], clamp);
  return (
    <div
      style={{
        ...(side
          ? sideBox(side)
          : { position: "absolute", left: 0, right: 0, top: height * HOOK_TOP }),
        color: "white",
        opacity: out,
        textShadow: SHADOW,
      }}
    >
      <TypeLines block={block} pair={pair} accent={accent}>
        {({ text, part, index, letter, last }) => {
          const line = (
            <MovingLine
              {...moving(block.lines.map((l) => l.text).join(" "), motion, frames)}
              text={text}
              frame={frame}
              letter={letter}
              word={(i) => {
                const title = part === "title";
                const p = spring({
                  frame: frame - (index + i) * 3,
                  fps,
                  config: title ? { damping: 12, stiffness: 210 } : { damping: 16, stiffness: 170 },
                });
                return title
                  ? { transform: `translateY(${(1 - p) * 70 * unit}px) scale(${p})` }
                  : { opacity: p, transform: `translateY(${(1 - p) * 34 * unit}px)` };
              }}
            />
          );
          return last ? (
            <Marked motion={motion} frame={frame} at={MARK_AT} color={accent}>
              {line}
            </Marked>
          ) : (
            line
          );
        }}
      </TypeLines>
    </div>
  );
}

/** What `MovingLine` needs to know of a whole text that is `frames` on screen. */
function moving(text: string, motion: CameraMotion, frames: number) {
  const letters = lettersIn(text);
  return { motion, letters, pace: byLetter(motion) ? letterPace(motion, letters, frames) : 0 };
}

/** How long a big text takes to leave, in frames. */
const BIG_LEAVES = 6;

/** A big text behind the person (C7): huge, in the brand's color, landing on its word. */
function BigText({
  text,
  top,
  side,
  accent,
  type,
  motion,
  frames,
}: {
  motion: CameraMotion;
  frames: number;
  text: string;
  top: number;
  side: HookSide | null;
  accent: string;
  type: CameraType;
}) {
  const frame = useCurrentFrame();
  const { width, height } = useVideoConfig();
  const look = useLook();
  const pair = typePair(type);
  const block = side
    ? besideBlock(text, type, side, { width, height })
    : behindBlock(text, type, { width, height });
  const place: CSSProperties = side
    ? sideBox(side)
    : { position: "absolute", left: 0, right: 0, top: top * height };
  const { lines, size } = block;
  const move = moving(text, motion, frames);
  const { fps } = useVideoConfig();
  const unit = useUnit();
  // It lands, keeps coming closer while it is read, and leaves: it is never a still sticker.
  const land = interpolate(frame, [0, 5], [1.14, 1], {
    ...clamp,
    easing: Easing.out(Easing.cubic),
  });
  const out = interpolate(frame, [frames - BIG_LEAVES, frames], [0, 1], {
    ...clamp,
    easing: Easing.in(Easing.quad),
  });
  const alive: CSSProperties = {
    transform: `translateY(${-out * 40 * unit}px) scale(${land * (1 + (0.05 * frame) / Math.max(1, frames))})`,
    opacity: 1 - out,
  };
  /** For the motions that go by words. */
  const word = (i: number): CSSProperties => {
    const p = spring({ frame: frame - i * 3, fps, config: { damping: 12, stiffness: 210 } });
    return { transform: `translateY(${(1 - p) * 70 * unit}px) scale(${p})` };
  };
  // A dark color needs a light edge, or it is lost on a dark wall.
  const edge = isDark(accent) ? "white" : INK;
  const step = size * 0.035;
  const relief = {
    color: accent,
    textShadow: [1, 2].map((n) => `${step * n * 0.6}px ${step * n * 0.6}px 0 ${edge}`).join(","),
  };
  if (pair) {
    return (
      <div
        style={{
          ...place,
          ...alive,
        }}
      >
        <TypeLines
          block={block}
          pair={pair}
          accent={accent}
          title={relief}
          second={{ color: "white", textShadow: SHADOW }}
        >
          {(line) => (
            <MovingLine
              {...move}
              text={line.text}
              frame={frame}
              letter={line.letter}
              word={(i) => word(line.index + i)}
            />
          )}
        </TypeLines>
      </div>
    );
  }
  return (
    <div
      style={{
        ...place,
        fontFamily: look.family,
        fontWeight: look.weight,
        fontSize: size,
        lineHeight: BRAND_LINE,
        letterSpacing: "-0.02em",
        textTransform: "uppercase",
        textAlign: "center",
        whiteSpace: "nowrap",
        ...relief,
        ...alive,
      }}
    >
      {lines.map((line, i) => (
        <div key={line.text}>
          <MovingLine
            {...move}
            text={line.text}
            frame={frame}
            word={(n) => word(i + n)}
            letter={lettersIn(
              lines
                .slice(0, i)
                .map((l) => l.text)
                .join(""),
            )}
          />
        </div>
      ))}
    </div>
  );
}

/**
 * What is shown again over a big text (C7): the person, cut out with the mask of this frame. The
 * same mask goes as a picture nobody sees: Remotion waits for a picture, not for a CSS mask.
 */
function CutOut({
  src,
  fill,
  children,
}: {
  src: string;
  fill: { x: number; y: number };
  children: ReactNode;
}) {
  const size = `${fill.x * 100}% ${fill.y * 100}%`;
  return (
    <>
      <Img src={src} style={{ position: "absolute", width: 1, height: 1, opacity: 0.001 }} />
      <AbsoluteFill
        style={{
          maskImage: `url("${src}")`,
          maskSize: size,
          maskPosition: "50% 50%",
          maskRepeat: "no-repeat",
        }}
      >
        {children}
      </AbsoluteFill>
    </>
  );
}

/** The person again, cut out, in front of the panel's edge (ADR 0054). */
function InFrontOfPanel({ props }: { props: CameraVideoProps }) {
  const frame = useCurrentFrame();
  const { height } = useVideoConfig();
  const down = panelDown(props.panel?.runs ?? [], frame);
  const person = personAt(props, frame);
  const piece = props.pieces.filter((p) => p.from <= frame).at(-1);
  const masks = props.panel?.masks;
  if (down <= 0 || !masks || !person || !piece) return null;
  const source = piece.source + Math.min(piece.frames - 1, frame - piece.from);
  const shown = Math.min(1, down) * (PANEL_HEIGHT * height + PANEL_OVER);
  return (
    <AbsoluteFill style={{ clipPath: `inset(0 0 ${height - shown}px 0)` }}>
      {/* No shadow: around the head it looks like a sticker, and it is cut at the panel's edge. */}
      <AbsoluteFill>
        <Camera props={props}>
          <CutOut
            src={resolve(props.base, `${masks}/${panelMask(person.asset, source)}`)}
            fill={person.fill}
          >
            {props.pieces.map((p) => (
              <Sequence key={p.from} from={p.from} durationInFrames={p.frames}>
                <Talk piece={p} props={props} silent />
              </Sequence>
            ))}
          </CutOut>
        </Camera>
      </AbsoluteFill>
    </AbsoluteFill>
  );
}

/** A sign when the talk counts things: the number in the brand's color, from the left. */
function Sign({
  text,
  frames,
  top,
  accent,
  type,
  motion,
}: {
  motion: CameraMotion;
  text: string;
  frames: number;
  top: number;
  accent: string;
  type: CameraType;
}) {
  const frame = useCurrentFrame();
  const { fps, height } = useVideoConfig();
  const look = useLook();
  const unit = useUnit();
  const p = spring({ frame, fps, config: { damping: 15, stiffness: 190 } });
  const out = interpolate(frame, [frames - 8, frames], [0, 1], clamp);
  const { number, label } = signParts(text);
  const pair = typePair(type);
  const { title, second } = signText(label, type);
  const move = moving(label, motion, frames - SIGN_LANDS);
  const away = 900 * unit;
  // A dark color is lost on the dark strip.
  const tint = isDark(accent) ? "white" : accent;
  return (
    <div
      style={{
        position: "absolute",
        left: 0,
        top: height * top,
        maxWidth: `${SIGN.widest * 100}%`,
        transform: `translateX(${-away * (1 - p) - away * out}px)`,
        display: "flex",
        alignItems: "stretch",
        fontFamily: look.family,
        fontWeight: look.weight,
        fontSize: SIGN.size * unit,
        lineHeight: SIGN.line,
        letterSpacing: "-0.02em",
        textTransform: "uppercase",
        ...(pair ? faceStyle(pair.title, pair.sign.title * unit) : {}),
      }}
    >
      {number ? (
        <span
          style={{
            background: accent,
            color: readableOn(accent),
            padding: `${SIGN.above * unit}px ${34 * unit}px ${SIGN.below * unit}px ${60 * unit}px`,
          }}
        >
          {number}
        </span>
      ) : null}
      <span
        style={{
          background: INK,
          color: "white",
          padding: `${SIGN.above * unit}px ${40 * unit}px ${SIGN.below * unit}px ${number ? 34 * unit : 60 * unit}px`,
        }}
      >
        <MovingLine {...move} text={title} frame={frame - SIGN_LANDS} letter={0} />
        {pair && second ? (
          <div style={{ ...faceStyle(pair.second, pair.sign.second * unit), color: tint }}>
            <MovingLine
              {...move}
              text={second}
              frame={frame - SIGN_LANDS}
              letter={lettersIn(title)}
            />
          </div>
        ) : null}
      </span>
    </div>
  );
}

/** A free text (ADR 0053, D3): centered on its place, coming in with the video's motion. */
function Label({
  label,
  type,
  motion,
  accent,
}: {
  label: CameraLabelSpan;
  type: CameraType;
  motion: CameraMotion;
  accent: string;
}) {
  const frame = useCurrentFrame();
  const { fps, width, height } = useVideoConfig();
  const look = useLook();
  const pair = typePair(type);
  const { lines, size } = labelBlock(label, type, { width, height }, label.widest);
  const move = moving(label.text, motion, label.frames);
  const p = spring({ frame, fps, config: { damping: 14, stiffness: 210 } });
  const out = interpolate(frame, [label.frames - 6, label.frames], [1, 0], clamp);
  return (
    <div
      style={{
        position: "absolute",
        left: label.x * width,
        top: label.y * height,
        transform: `translate(-50%, -50%) scale(${0.8 + 0.2 * p})`,
        opacity: Math.min(1, frame / 3) * out,
        fontFamily: look.family,
        fontWeight: look.weight,
        letterSpacing: "-0.02em",
        textTransform: "uppercase",
        textAlign: "center",
        whiteSpace: "nowrap",
        ...(pair ? faceStyle(pair.title, size) : {}),
        fontSize: size,
        lineHeight: LABEL_LINE,
        color: label.size === "large" && !isDark(accent) ? accent : "white",
        textShadow: SHADOW,
      }}
    >
      {lines.map((line, i) => (
        <div key={line}>
          <MovingLine
            {...move}
            text={line}
            frame={frame}
            letter={lettersIn(lines.slice(0, i).join(""))}
          />
        </div>
      ))}
    </div>
  );
}

/** A line that draws itself, as a hand would. */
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

/** A step of the list: it comes in from the left on its word and its tick is drawn. */
function Step({
  text,
  at,
  current,
  accent,
}: {
  text: string;
  at: number;
  current: boolean;
  accent: string;
}) {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const unit = useUnit();
  if (frame < at) return null;
  const p = spring({ frame: frame - at, fps, config: { damping: 14, stiffness: 200 } });
  const tick = interpolate(frame, [at + 5, at + 13], [0, 1], {
    ...clamp,
    easing: Easing.out(Easing.quad),
  });
  // The one being named is bigger; the ones before stay, smaller.
  const box = (current ? 66 : 52) * unit;
  return (
    <div
      style={{
        display: "flex",
        alignItems: "center",
        gap: 20 * unit,
        padding: `${9 * unit}px ${30 * unit}px ${11 * unit}px ${12 * unit}px`,
        borderRadius: 20 * unit,
        background: current ? INK : "rgba(13,13,13,.72)",
        color: current ? "white" : "rgba(255,255,255,.82)",
        fontSize: (current ? 62 : 48) * unit,
        transform: `translateX(${(1 - p) * -520 * unit}px)`,
      }}
    >
      <svg width={box} height={box} viewBox="0 0 60 60" aria-hidden="true">
        <rect x={3} y={3} width={54} height={54} rx={15} fill={accent} />
        <Draw d="M16 31 L26 42 L45 19" p={tick} width={8} color={readableOn(accent)} />
      </svg>
      {text}
    </div>
  );
}

/** The list of steps (C6a), up on the left: each one comes in when it is named and gets ticked. */
function StepList({
  items,
  frames,
  accent,
}: {
  items: { text: string; at: number }[];
  frames: number;
  accent: string;
}) {
  const frame = useCurrentFrame();
  const { height } = useVideoConfig();
  const look = useLook();
  const unit = useUnit();
  const out = interpolate(frame, [frames - 8, frames], [0, 1], {
    ...clamp,
    easing: Easing.in(Easing.quad),
  });
  const current = items.findLastIndex((item) => item.at <= frame);
  return (
    <div
      style={{
        position: "absolute",
        left: 56 * unit,
        top: height * 0.11,
        display: "flex",
        flexDirection: "column",
        alignItems: "flex-start",
        gap: 12 * unit,
        fontFamily: look.family,
        fontWeight: look.weight,
        letterSpacing: "-0.02em",
        transform: `translateX(${-760 * unit * out}px)`,
      }}
    >
      {items.map((item, i) => (
        <Step key={item.at} {...item} current={i === current} accent={accent} />
      ))}
    </div>
  );
}

/**
 * A circle as if drawn with a marker over something in the take (C6c): a little more than one turn,
 * each a bit off the other, as nobody draws a perfect one. `box`: the corners of what it circles,
 * from 0 to 1 of the frame.
 */
function HandCircle({ at, box }: { at: number; box: [number, number, number, number] }) {
  const frame = useCurrentFrame();
  const { width, height } = useVideoConfig();
  const unit = useUnit();
  if (frame < at) return null;
  const [x0, y0, x1, y1] = box;
  const w = ((x1 - x0) * width) / 2 + 75 * unit;
  const h = ((y1 - y0) * height) / 2 + 70 * unit;
  const p = interpolate(frame, [at, at + 11], [0, 1], {
    ...clamp,
    easing: Easing.inOut(Easing.quad),
  });
  const points = Array.from({ length: 49 }, (_, i) => {
    const turn = (i / 48) * 1.13;
    const angle = -2.3 + turn * Math.PI * 2;
    const off = 1 + 0.07 * turn + 0.025 * Math.sin(angle * 3 + 1);
    return `${(Math.cos(angle) * w * off).toFixed(1)} ${(Math.sin(angle) * h * off).toFixed(1)}`;
  });
  const d = `M${points.join("L")}`;
  const center = `${(((x0 + x1) / 2) * width).toFixed(1)} ${(((y0 + y1) / 2) * height).toFixed(1)}`;
  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      style={{ position: "absolute", inset: 0, overflow: "visible" }}
      aria-hidden="true"
    >
      <g transform={`translate(${center}) rotate(-6)`}>
        <Draw d={d} p={p} width={22 * unit} color="rgba(0,0,0,.35)" />
        <Draw d={d} p={p} width={14 * unit} color={WARM} />
      </g>
    </svg>
  );
}

/** A card of the comparison: it flies in from its side, tilted, with its photo and what it says. */
function Card({
  text,
  at,
  image,
  side,
  accent,
  base,
}: CameraCompareProps["cards"][number] & { side: -1 | 1; accent: string; base: string }) {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const unit = useUnit();
  if (frame < at) return null;
  const p = spring({ frame: frame - at, fps, config: { damping: 13, stiffness: 170 } });
  return (
    <div
      style={{
        position: "absolute",
        top: 0,
        left: side < 0 ? 0 : undefined,
        right: side > 0 ? 0 : undefined,
        width: 440 * unit,
        borderRadius: 30 * unit,
        overflow: "hidden",
        border: `${10 * unit}px solid white`,
        background: "white",
        boxShadow: `0 ${18 * unit}px ${50 * unit}px rgba(0,0,0,.45)`,
        transform: `translateX(${side * (1 - p) * 640 * unit}px) rotate(${side * (3 + (1 - p) * 14)}deg)`,
      }}
    >
      {image ? <CardPhoto image={image} base={base} /> : null}
      {text ? (
        <div
          style={{
            padding: `${8 * unit}px ${12 * unit}px ${12 * unit}px`,
            textAlign: "center",
            background: side < 0 ? INK : accent,
            color: side < 0 ? "white" : readableOn(accent),
            fontSize: 54 * unit,
            lineHeight: 1.1,
          }}
        >
          {text}
        </div>
      ) : null}
    </div>
  );
}

/** The photo of a card: a photo, or the take stopped on its frame. */
function CardPhoto({ image, base }: { image: CameraCardImage; base: string }) {
  const unit = useUnit();
  const style: CSSProperties = useFootageStyle()({
    display: "block",
    width: "100%",
    height: 290 * unit,
    objectFit: "cover",
    objectPosition: `${image.x * 100}% 50%`,
  });
  const src = resolve(base, image.src);
  return image.kind === "photo" ? (
    <Img src={src} style={style} />
  ) : (
    <div style={{ position: "relative", height: 290 * unit }}>
      <Freeze frame={image.source}>
        <OffthreadVideo src={src} muted style={style} />
      </Freeze>
    </div>
  );
}

/** Two things side by side (C6b): one card from each side and the «≠» between them. */
function CompareCards({
  cards,
  versusAt,
  frames,
  accent,
  base,
}: Omit<CameraCompareProps, "from"> & { accent: string; base: string }) {
  const frame = useCurrentFrame();
  const { fps, width, height } = useVideoConfig();
  const look = useLook();
  const unit = useUnit();
  // The same group in both formats: in 16:9 the cards stay together, not at the edges.
  const group = 940 * unit;
  const out = interpolate(frame, [frames - 7, frames], [0, 1], {
    ...clamp,
    easing: Easing.in(Easing.quad),
  });
  const versus =
    versusAt === null
      ? 0
      : spring({ frame: frame - versusAt, fps, config: { damping: 10, stiffness: 240 } });
  const [a, b] = cards;
  return (
    <div
      style={{
        position: "absolute",
        left: (width - group) / 2,
        width: group,
        top: height * 0.1,
        height: 400 * unit,
        fontFamily: look.family,
        fontWeight: look.weight,
        letterSpacing: "-0.02em",
        transform: `translateY(${-(height * 0.1 + 420 * unit) * out}px)`,
      }}
    >
      {a ? <Card {...a} side={-1} accent={accent} base={base} /> : null}
      {b ? <Card {...b} side={1} accent={accent} base={base} /> : null}
      {versusAt !== null && frame >= versusAt ? (
        <div
          style={{
            position: "absolute",
            left: "50%",
            top: 120 * unit,
            width: 150 * unit,
            height: 150 * unit,
            marginLeft: -75 * unit,
            borderRadius: 75 * unit,
            background: WARM,
            color: INK,
            fontSize: 118 * unit,
            lineHeight: `${138 * unit}px`,
            textAlign: "center",
            boxShadow: `0 ${10 * unit}px ${30 * unit}px rgba(0,0,0,.45)`,
            transform: `scale(${versus}) rotate(${(1 - versus) * -120}deg)`,
          }}
        >
          ≠
        </div>
      ) : null}
    </div>
  );
}

/**
 * The end card: two sheets come in from the side (the brand's color, then dark), the logo lands
 * and the phrase rises word by word.
 */
function ClosingCard({
  text,
  logo,
  accent,
  lead,
  type,
  motion,
}: {
  motion: CameraMotion;
  text: string;
  logo: string | null;
  accent: string;
  type: CameraType;
  /** Frames it starts before the talk ends: the sheets come in over its last words. */
  lead: number;
}) {
  const frame = useCurrentFrame();
  const { fps, width, durationInFrames } = useVideoConfig();
  const look = useLook();
  const unit = useUnit();
  const sheet = (at: number) =>
    interpolate(frame, [at, at + 9], [-1.35, 0], { ...clamp, easing: Easing.out(Easing.cubic) });
  const land = spring({ frame: frame - lead, fps, config: { damping: 14, stiffness: 150 } });
  const pair = typePair(type);
  const spoken = frame - lead - closingSpeaks(logo !== null);
  const tint = isDark(accent) ? "white" : accent;
  const move = moving(text, motion, durationInFrames - lead);
  const rise = (i: number): CSSProperties => {
    const p = spring({
      frame: spoken - i * 2,
      fps,
      config: { damping: 15, stiffness: 190 },
    });
    return { opacity: p, transform: `translateY(${(1 - p) * 34 * unit}px)` };
  };
  const drift = 1 + 0.025 * Math.max(0, (frame - lead - 10) / fps);
  const layer = (at: number, color: string) => (
    <AbsoluteFill style={{ transform: `translateX(${sheet(at) * width}px)`, overflow: "visible" }}>
      <AbsoluteFill style={{ background: color }} />
      <div
        style={{
          position: "absolute",
          top: 0,
          bottom: 0,
          right: -260 * unit,
          width: 520 * unit,
          background: color,
          transform: "skewX(-12deg)",
        }}
      />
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
          gap: 70 * unit,
          padding: `0 ${70 * unit}px`,
          transform: `scale(${drift})`,
          opacity: frame < lead ? 0 : 1,
        }}
      >
        {logo ? (
          <Img
            src={logo}
            style={{
              // A box, not a limit: a small logo grows to fill it.
              width: 620 * unit,
              height: 380 * unit,
              objectFit: "contain",
              transform: `translateY(${(1 - land) * -160 * unit}px) scale(${0.6 + 0.4 * land})`,
              opacity: Math.min(1, land * 2),
            }}
          />
        ) : null}
        {pair && text ? (
          <div style={{ color: "white" }}>
            <TypeLines
              block={typeBlock(text, pair, {
                width: 920 * unit,
                height: 330 * unit,
                short: 760 * unit,
              })}
              pair={pair}
              accent={tint}
            >
              {({ text: words, index, letter, last }) => {
                const line = (
                  <MovingLine
                    {...move}
                    text={words}
                    frame={spoken}
                    letter={letter}
                    word={(i) => rise(index + i)}
                  />
                );
                return last ? (
                  <Marked motion={motion} frame={spoken} at={MARK_AT} color={tint}>
                    {line}
                  </Marked>
                ) : (
                  line
                );
              }}
            </TypeLines>
          </div>
        ) : (
          <div
            style={{
              display: "flex",
              flexWrap: "wrap",
              justifyContent: "center",
              gap: `0 ${18 * unit}px`,
              maxWidth: 960 * unit,
              fontFamily: look.family,
              fontWeight: look.weight,
              fontSize: 70 * unit,
              lineHeight: 1.15,
              letterSpacing: "-0.02em",
              color: "white",
            }}
          >
            {text.split(" ").map((word, i, words) => {
              const line = (
                <MovingLine
                  {...move}
                  text={word}
                  frame={spoken}
                  letter={lettersIn(words.slice(0, i).join(""))}
                  word={() => rise(i)}
                />
              );
              return (
                // biome-ignore lint/suspicious/noArrayIndexKey: the words never change place
                <span key={i}>
                  {i === words.length - 1 ? (
                    <Marked motion={motion} frame={spoken} at={MARK_AT} color={tint}>
                      {line}
                    </Marked>
                  ) : (
                    line
                  )}
                </span>
              );
            })}
          </div>
        )}
      </AbsoluteFill>
    </AbsoluteFill>
  );
}

/** The phrase at the end over the person, who is still talking (ADR 0054): low, with the logo. */
function ClosingOver({
  text,
  logo,
  accent,
  type,
  motion,
}: {
  text: string;
  logo: string | null;
  accent: string;
  type: CameraType;
  motion: CameraMotion;
}) {
  const frame = useCurrentFrame();
  const { fps, durationInFrames, height } = useVideoConfig();
  const look = useLook();
  const unit = useUnit();
  const pair = typePair(type);
  const tint = isDark(accent) ? "white" : accent;
  const move = moving(text, motion, durationInFrames);
  const words = text.split(" ");
  const land = spring({ frame: frame - 6, fps, config: { damping: 15, stiffness: 170 } });
  const rise = (i: number): CSSProperties => {
    const p = spring({ frame: frame - i * 2, fps, config: { damping: 15, stiffness: 190 } });
    return { opacity: Math.min(1, p), transform: `translateY(${(1 - p) * 60 * unit}px)` };
  };
  return (
    <AbsoluteFill>
      <AbsoluteFill
        style={{
          background: "linear-gradient(transparent 42%, rgba(0,0,0,.62) 74%, rgba(0,0,0,.72))",
          opacity: interpolate(frame, [0, 8], [0, 1], clamp),
        }}
      />
      <div
        style={{
          position: "absolute",
          left: 60 * unit,
          right: 60 * unit,
          bottom: height * 0.17,
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          gap: 30 * unit,
          color: "white",
          textShadow: SHADOW,
        }}
      >
        {pair ? (
          <TypeLines
            block={typeBlock(text, pair, {
              width: 940 * unit,
              height: 330 * unit,
              short: 760 * unit,
            })}
            pair={pair}
            accent={tint}
          >
            {({ text: line, index, letter, last }) => {
              const drawn = (
                <MovingLine
                  {...move}
                  text={line}
                  frame={frame}
                  letter={letter}
                  word={(i) => rise(index + i)}
                />
              );
              return last ? (
                <Marked motion={motion} frame={frame} at={MARK_AT} color={tint}>
                  {drawn}
                </Marked>
              ) : (
                drawn
              );
            }}
          </TypeLines>
        ) : (
          <div
            style={{
              fontFamily: look.family,
              fontWeight: look.weight,
              fontSize: 92 * unit,
              lineHeight: 1.1,
              letterSpacing: "-0.02em",
              textAlign: "center",
            }}
          >
            <MovingLine {...move} text={words.join(" ")} frame={frame} letter={0} word={rise} />
          </div>
        )}
        {logo ? (
          <Img
            src={logo}
            style={{
              width: 300 * unit,
              height: 110 * unit,
              objectFit: "contain",
              opacity: Math.min(1, land),
              transform: `scale(${0.7 + 0.3 * land})`,
            }}
          />
        ) : null}
      </div>
    </AbsoluteFill>
  );
}

/** Frames the end card comes in over the last words. */
const CLOSING_LEAD = 10;

/** The music: the code's or the uploaded one, making room for the voice, and fading at the end. */
function Music({
  music,
  words,
  frames,
  base,
}: {
  music: { src: string; volume: number; uploaded: boolean };
  words: CameraVideoProps["captions"]["words"];
  frames: number;
  base: string;
}) {
  const duck = useMemo(() => musicDuck(words, frames), [words, frames]);
  // The code's ends on its own chord; an uploaded one fades in the last half second.
  const fade = (f: number) => (music.uploaded ? Math.min(1, (frames - f) / (EDIT_FPS / 2)) : 1);
  return (
    <Audio
      src={resolve(base, music.src)}
      volume={(f) => music.volume * (duck[f] ?? 1) * Math.max(0, fade(f))}
      loop={music.uploaded}
    />
  );
}

/** A piece of the talk, from its recording. In the export, with the voice cleaned by the worker. */
function Talk({
  piece,
  props,
  silent = false,
}: {
  piece: CameraVideoProps["pieces"][number];
  props: Pick<CameraVideoProps, "people" | "base">;
  silent?: boolean;
}) {
  const person = props.people[piece.person];
  if (!person) return null;
  const voice = person.voice ? resolve(props.base, person.voice) : null;
  return (
    <>
      <Framed
        framing={person.framing}
        x={0.5}
        media={(style, copy) => (
          <OffthreadVideo
            src={resolve(props.base, person.src)}
            trimBefore={piece.source}
            pauseWhenBuffering
            muted={silent || copy || voice !== null}
            style={style}
          />
        )}
      />
      {voice && !silent ? <Audio src={voice} trimBefore={piece.source} /> : null}
    </>
  );
}

/**
 * Only in the panel's player, where each piece is a video that has to load: it starts to, this many
 * frames before its turn. If it is still not there, the player waits (`pauseWhenBuffering`) and the
 * last picture stays under it, instead of black (`Held`, 2026-12-30). Not more than this: each one
 * is a video open at the same time, and a computer decodes only a few.
 */
const AHEAD = EDIT_FPS;
/** The piece before stays a moment under the new one. */
const AFTER = 10;
const HELD: CSSProperties = { opacity: 1 };

export function CameraVideo(props: CameraVideoProps) {
  const look = lookOf(props.font);
  const pair = typePair(props.type);
  const groups = useMemo(() => captionGroups(props.captions.words), [props.captions.words]);
  const frames = cameraVideoFrames(props);
  const { music, effects, takes } = props.sound;
  const frame = useCurrentFrame();
  const under = props.behind.find((b) => frame >= b.from && frame < b.from + b.frames);
  const down = Math.min(1, panelDown(props.panel?.runs ?? [], frame));
  // The shade above makes the texts in front readable; over a big word it only dirties its color.
  const shade =
    (1 - down) *
    props.behind.reduce(
      (least, b) =>
        Math.min(
          least,
          interpolate(
            frame,
            [b.from - 6, b.from, b.from + b.frames, b.from + b.frames + 6],
            [1, 0, 0, 1],
            clamp,
          ),
        ),
      1,
    );
  return (
    <LookContext.Provider value={look}>
      <FootageColor color={colorOn(props.color, props.demos ?? [], frame)}>
        <AbsoluteFill style={{ backgroundColor: "black" }}>
          {props.font ? <FontGate look={look} /> : null}
          {pair
            ? [pair.title, pair.second].map((face) => (
                <FontGate
                  key={face.family}
                  look={{ family: faceFamily(face), weight: face.weight, italic: face.italic }}
                />
              ))
            : null}
          <Transitioned cues={props.transitions ?? []} color={props.accent ?? WARM}>
            <Camera props={props}>
              <Held
                frame={(media) => (
                  <Framed
                    framing={personAt(props, frame)?.framing ?? "cover"}
                    x={0.5}
                    media={(style, copy) => (copy ? null : media(style))}
                  />
                )}
              >
                {props.pieces.map((piece) => (
                  <Sequence
                    key={piece.from}
                    from={piece.from}
                    durationInFrames={piece.frames}
                    premountFor={AHEAD}
                    postmountFor={AFTER}
                    styleWhilePostmounted={HELD}
                  >
                    <Talk piece={piece} props={props} />
                  </Sequence>
                ))}
              </Held>
            </Camera>
            {props.behind.map((text) => (
              <Sequence key={text.from} from={text.from} durationInFrames={text.frames}>
                <BigText
                  text={text.text}
                  top={text.top}
                  side={text.side ?? null}
                  accent={props.accent ?? WARM}
                  type={props.type}
                  motion={props.motion}
                  frames={text.frames}
                />
              </Sequence>
            ))}
            {under?.masks ? (
              <Camera props={props}>
                <CutOut
                  src={resolve(
                    props.base,
                    `${under.masks}/${Math.min(under.frames - 1, frame - under.from)}.png`,
                  )}
                  fill={personAt(props, under.from)?.fill ?? { x: 1, y: 1 }}
                >
                  {props.pieces.map((piece) => (
                    <Sequence key={piece.from} from={piece.from} durationInFrames={piece.frames}>
                      <Talk piece={piece} props={props} silent />
                    </Sequence>
                  ))}
                </CutOut>
              </Camera>
            ) : null}
            {props.covers.map((cover) => (
              <Sequence
                key={cover.from}
                from={cover.from}
                durationInFrames={cover.frames}
                premountFor={AHEAD}
              >
                <TakePart split={cover.split} format={props.format}>
                  <Entering enter={cover.enter} frames={cover.frames}>
                    <Framed
                      framing={cover.framing}
                      x={cover.x}
                      media={(style, copy) =>
                        cover.kind === "photo" ? (
                          <Img src={resolve(props.base, cover.src)} style={style} />
                        ) : (
                          <OffthreadVideo
                            src={resolve(props.base, cover.src)}
                            trimBefore={cover.source}
                            pauseWhenBuffering
                            muted={takes === 0 || copy}
                            // Low, coming in and leaving softly: the voice goes on over it.
                            volume={(f) => takes * Math.min(1, f / 3, (cover.frames - f) / 4)}
                            style={style}
                          />
                        )
                      }
                    />
                    {cover.mark ? <HandCircle at={cover.mark.at} box={cover.mark.box} /> : null}
                  </Entering>
                </TakePart>
              </Sequence>
            ))}
          </Transitioned>
          <AbsoluteFill
            style={{
              background: `linear-gradient(to bottom, rgba(0,0,0,${0.34 * shade}), transparent 24%, transparent 55%, rgba(0,0,0,.42))`,
            }}
          />
          {props.panel ? (
            <CameraPanel
              panel={props.panel}
              type={props.type}
              accent={props.accent ?? WARM}
              resolve={(path) => resolve(props.base, path)}
            />
          ) : null}
          <InFrontOfPanel props={props} />
          <LightLeak accents={props.accents} />
          <SideLogo props={props} />
          {props.hook ? (
            <Sequence durationInFrames={props.hook.frames}>
              {pair && props.hook.block ? (
                <PairHook
                  block={props.hook.block}
                  pair={pair}
                  frames={props.hook.frames}
                  accent={props.accent ?? WARM}
                  motion={props.motion}
                  side={props.hook.side ?? null}
                />
              ) : (
                <Hook
                  text={props.hook.text}
                  frames={props.hook.frames}
                  accent={props.accent ?? WARM}
                  motion={props.motion}
                  side={props.hook.side ?? null}
                />
              )}
            </Sequence>
          ) : null}
          {props.signs.map((sign) => (
            <Sequence key={sign.from} from={sign.from} durationInFrames={sign.frames}>
              <Sign
                text={sign.text}
                frames={sign.frames}
                top={sign.top}
                accent={props.accent ?? WARM}
                type={props.type}
                motion={props.motion}
              />
            </Sequence>
          ))}
          {(props.graphics ?? []).map((graphic) => (
            <Sequence
              key={`graphic-${graphic.at}`}
              from={graphic.from}
              durationInFrames={graphic.frames}
            >
              <CameraGraphic graphic={graphic} accent={props.accent} type={props.type} />
            </Sequence>
          ))}
          {(props.labels ?? []).map((label) => (
            <Sequence key={`label-${label.at}`} from={label.from} durationInFrames={label.frames}>
              <Label
                label={label}
                type={props.type}
                motion={props.motion}
                accent={props.accent ?? WARM}
              />
            </Sequence>
          ))}
          {props.steps ? (
            <Sequence from={props.steps.from} durationInFrames={props.steps.frames}>
              <StepList
                items={props.steps.items.map((item) => ({
                  text: item.text,
                  at: item.at - (props.steps?.from ?? 0),
                }))}
                frames={props.steps.frames}
                accent={props.accent ?? WARM}
              />
            </Sequence>
          ) : null}
          {props.compare ? (
            <Sequence
              from={props.compare.from}
              durationInFrames={props.compare.frames}
              premountFor={EDIT_FPS}
            >
              <CompareCards
                cards={props.compare.cards.map((card) => ({
                  ...card,
                  at: card.at - (props.compare?.from ?? 0),
                }))}
                versusAt={
                  props.compare.versusAt === null
                    ? null
                    : props.compare.versusAt - props.compare.from
                }
                frames={props.compare.frames}
                accent={props.accent ?? WARM}
                base={props.base}
              />
            </Sequence>
          ) : null}
          {props.captions.settings.show && groups.length > 0 ? (
            <Captions
              groups={groups}
              settings={props.captions.settings}
              accent={props.accent ?? WARM}
              plain={props.style === "sober"}
            />
          ) : null}
          {music?.src ? (
            <Music
              music={{ ...music, src: music.src }}
              words={props.captions.words}
              frames={frames}
              base={props.base}
            />
          ) : null}
          {effects ? (
            <Audio src={resolve(props.base, effects)} volume={CAMERA_EFFECTS_VOLUME} />
          ) : null}
          {props.closing?.over ? (
            <Sequence from={props.closing.from} durationInFrames={props.closing.frames}>
              <ClosingOver
                text={props.closing.text}
                logo={props.closing.logo ? resolve(props.base, props.closing.logo) : null}
                accent={props.accent ?? WARM}
                type={props.type}
                motion={props.motion}
              />
            </Sequence>
          ) : null}
          {props.closing && !props.closing.over ? (
            <Sequence from={Math.max(0, props.closing.from - CLOSING_LEAD)}>
              <ClosingCard
                text={props.closing.text}
                logo={props.closing.logo ? resolve(props.base, props.closing.logo) : null}
                accent={props.accent ?? WARM}
                lead={Math.min(CLOSING_LEAD, props.closing.from)}
                type={props.type}
                motion={props.motion}
              />
            </Sequence>
          ) : null}
        </AbsoluteFill>
      </FootageColor>
    </LookContext.Provider>
  );
}
