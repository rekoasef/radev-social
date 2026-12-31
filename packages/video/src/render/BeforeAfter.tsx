import type { CSSProperties } from "react";
import {
  AbsoluteFill,
  Easing,
  Freeze,
  interpolate,
  OffthreadVideo,
  Sequence,
  staticFile,
  useCurrentFrame,
} from "remotion";
import { type BeforeAfterProps, fitLine, recordedAt, spokenTime } from "../camera/before-after";
import { type TypeFace, typePair } from "../camera/type";
import { FontGate, isDark, lookOf, readableOn, WARM } from "./edit-text";
import { faceFamily } from "./type-text";

// «Antes y después»: the recording as it was filmed and the finished video, on the same instant; the
// finished one, bigger, so that its captions are read. Under them, all that was recorded: what stayed
// and what was taken out. Only drawn by the worker, over the MP4 it has just exported.

const LEFT = 44;
/** TikTok's buttons take the right edge and its texts the bottom: everything stays clear of them. */
const WIDTH = 916;
const TOP = 446;
const GAP = 22;
const CREAM = "#F7F1E4";
const DIM = "rgba(247,241,228,.62)";
const TEXT: CSSProperties = { fontFamily: "Montserrat", fontWeight: 600 };
const SERIF: TypeFace = {
  family: "Instrument Serif",
  weight: 400,
  italic: true,
  width: 0.8,
  line: 1,
};
const clamp = { extrapolateLeft: "clamp", extrapolateRight: "clamp" } as const;

function Label({ text, accent }: { text: string; accent?: string }) {
  return (
    <div style={{ position: "absolute", top: -78, left: -40, right: -40, textAlign: "center" }}>
      <span
        style={{
          ...TEXT,
          display: "inline-block",
          fontSize: accent ? 36 : 29,
          lineHeight: "62px",
          padding: "0 26px",
          borderRadius: 31,
          whiteSpace: "nowrap",
          color: accent ? readableOn(accent) : CREAM,
          background: accent ?? "#3A342A",
        }}
      >
        {text}
      </span>
    </div>
  );
}

const FILL: CSSProperties = { width: "100%", height: "100%", objectFit: "cover" };

function Recording({ pieces, frames }: Pick<BeforeAfterProps, "pieces" | "frames">) {
  const last = pieces.at(-1);
  const end = last ? last.at + last.frames : 0;
  const video = (src: string, source: number) => (
    <OffthreadVideo src={staticFile(src)} trimBefore={source} muted style={FILL} />
  );
  return (
    <>
      {pieces.map((piece) => (
        <Sequence key={piece.at} from={piece.at} durationInFrames={piece.frames}>
          {video(piece.src, piece.source)}
        </Sequence>
      ))}
      {/* The end card comes after the talk: there is no recording under it. */}
      {last && frames > end && (
        <Sequence from={end} durationInFrames={frames - end}>
          <Freeze frame={0}>{video(last.src, last.source + last.frames - 1)}</Freeze>
        </Sequence>
      )}
    </>
  );
}

function Strip(props: { pieces: BeforeAfterProps["pieces"]; recorded: number; accent: string }) {
  const { pieces, recorded, accent } = props;
  const frame = useCurrentFrame();
  const x = (place: number) => (place / Math.max(1, recorded)) * WIDTH;
  const own = pieces.findLast((p) => p.at <= frame);
  return (
    <>
      <div
        style={{
          position: "absolute",
          inset: 0,
          borderRadius: 12,
          background: "repeating-linear-gradient(120deg,#39332A 0 6px,#262119 6px 14px)",
        }}
      />
      {pieces.map((piece) => (
        <div
          key={piece.at}
          style={{
            position: "absolute",
            top: 0,
            bottom: 0,
            left: x(piece.place),
            width: x(piece.frames),
            borderRadius: 7,
            background: accent,
            opacity: piece === own ? 1 : 0.5,
          }}
        />
      ))}
      <div
        style={{
          position: "absolute",
          top: -12,
          bottom: -12,
          width: 6,
          marginLeft: -3,
          left: x(recordedAt(pieces, frame)),
          borderRadius: 3,
          background: "white",
          boxShadow: "0 0 0 3px #17130C",
        }}
      />
    </>
  );
}

export function BeforeAfter(props: BeforeAfterProps) {
  const { pieces, frames, recorded, call } = props;
  const frame = useCurrentFrame();
  // On the dark ground a dark color of the brand would not be read.
  const accent = props.accent && !isDark(props.accent) ? props.accent : WARM;
  const look = lookOf(props.font);
  const pair = typePair(props.type);
  const strong: TypeFace = pair?.title ?? {
    family: look.family,
    weight: look.weight,
    width: 1,
    line: 1.1,
  };
  const soft = pair?.second ?? SERIF;
  const written = (face: TypeFace): CSSProperties => ({
    // `lookOf` already gives the whole list of families.
    fontFamily: face.family.includes("'") ? face.family : faceFamily(face),
    fontWeight: face.weight,
    fontStyle: face.italic ? "italic" : "normal",
    letterSpacing: `${face.tracking ?? 0}em`,
    textTransform: face.upper ? "uppercase" : "none",
    whiteSpace: "nowrap",
  });
  // With something to ask of who watches, the videos leave it the room under the strip.
  const after = call ? { w: 495, h: 880 } : { w: 572, h: 1017 };
  const before = { w: 322, h: 572 };
  const left = LEFT + (WIDTH - before.w - GAP - after.w) / 2;
  const times = [
    { ...spokenTime(recorded), of: "de grabación", size: call ? 62 : 82, color: DIM },
    { ...spokenTime(frames), of: "de video", size: call ? 88 : 116, color: accent },
  ];
  const strip = TOP + after.h + 31;
  // The first frame is already the cover: only the emphasis moves.
  const grow = interpolate(frame, [0, 14], [1.05, 1], {
    ...clamp,
    easing: Easing.out(Easing.cubic),
  });
  return (
    <AbsoluteFill
      style={{
        background: `radial-gradient(circle at 62% 42%, color-mix(in srgb, ${accent} 17%, #17130C) 0%, #1B1610 58%, #120F0A 100%)`,
      }}
    >
      <FontGate
        look={{
          family: faceFamily(soft),
          weight: soft.weight,
          ...(soft.italic ? { italic: true } : {}),
        }}
      />
      <FontGate look={{ family: String(written(strong).fontFamily), weight: strong.weight }} />
      <FontGate look={{ family: "Montserrat", weight: 600 }} />
      <div
        style={{
          position: "absolute",
          top: 120,
          height: 230,
          left: LEFT,
          width: WIDTH,
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          justifyContent: "center",
          gap: 14,
        }}
      >
        <div
          style={{
            ...written(soft),
            fontSize: fitLine(props.top, soft, WIDTH, 88),
            lineHeight: 1,
            color: CREAM,
          }}
        >
          {props.top}
        </div>
        <div
          style={{
            ...written(strong),
            fontSize: fitLine(props.bottom, strong, WIDTH * 0.94, 100),
            lineHeight: 1.1,
            color: accent,
            transform: `scale(${grow})`,
          }}
        >
          {props.bottom}
        </div>
      </div>

      <div style={{ position: "absolute", left, top: TOP, width: before.w, height: before.h }}>
        <div
          style={{
            position: "absolute",
            inset: 0,
            borderRadius: 30,
            overflow: "hidden",
            boxShadow: "0 20px 50px rgba(0,0,0,.45)",
          }}
        >
          <Recording pieces={pieces} frames={frames} />
        </div>
        <Label text="Sin editar" />
      </div>
      <div
        style={{
          position: "absolute",
          left: left + before.w + GAP,
          top: TOP,
          width: after.w,
          height: after.h,
        }}
      >
        <div
          style={{
            position: "absolute",
            inset: 0,
            borderRadius: 30,
            overflow: "hidden",
            boxShadow: `0 0 0 5px ${accent}, 0 30px 80px rgba(0,0,0,.55)`,
          }}
        >
          <OffthreadVideo src={staticFile(props.after)} style={FILL} />
        </div>
        <Label text="Editado con IA" accent={accent} />
      </div>

      <div
        style={{
          position: "absolute",
          left,
          top: TOP + before.h + (call ? 30 : 44),
          width: before.w,
          display: "flex",
          flexDirection: "column",
          gap: call ? 20 : 48,
        }}
      >
        {times.map((time) => (
          <div key={time.of}>
            <div
              style={{
                ...written(strong),
                fontSize: fitLine(time.value, strong, before.w, time.size),
                lineHeight: 1,
                color: time.color,
              }}
            >
              {time.value}
            </div>
            <div style={{ ...TEXT, fontSize: 32, marginTop: 10, color: CREAM, opacity: 0.8 }}>
              {time.unit}
              {time.of}
            </div>
          </div>
        ))}
      </div>

      <div style={{ position: "absolute", left: LEFT, top: strip, width: WIDTH, height: 62 }}>
        <Strip pieces={pieces} recorded={recorded} accent={accent} />
      </div>
      {call && (
        <div
          style={{
            ...written(strong),
            position: "absolute",
            left: LEFT,
            top: strip + 92,
            width: WIDTH,
            textAlign: "center",
            fontSize: fitLine(call, strong, WIDTH, 70),
            lineHeight: 1.1,
            color: CREAM,
          }}
        >
          {call}
        </div>
      )}
    </AbsoluteFill>
  );
}
