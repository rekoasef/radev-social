import type { CSSProperties } from "react";
import {
  AbsoluteFill,
  Audio,
  Easing,
  interpolate,
  OffthreadVideo,
  staticFile,
  useCurrentFrame,
} from "remotion";
import "../../../packages/video/src/render/edit-fonts";

/** `at`: frame of the cut; `source`: frame of the recording. */
type Segment = { at: number; frames: number; source: number };
export type Props = { from: number; frames: number; recorded: number; segments: Segment[] };

const AMBER = "#FFC94D";
const CREAM = "#F7F1E4";
const DIM = "rgba(247,241,228,.62)";
const BOLD: CSSProperties = { fontFamily: "Unbounded", fontWeight: 800 };
const SERIF: CSSProperties = { fontFamily: "Instrument Serif", fontStyle: "italic" };
const TEXT: CSSProperties = { fontFamily: "Montserrat", fontWeight: 600 };
const clamp = { extrapolateLeft: "clamp", extrapolateRight: "clamp" } as const;

// TikTok's buttons take the right edge and its texts the bottom: everything stays clear of them.
const LEFT = 44;
const RIGHT = 960;
const TOP = 446;
const AFTER = { w: 572, h: 1017 };
const BEFORE = { w: 322, h: 572 };

function Side(props: { file: string; label: string; strong?: boolean; box: CSSProperties }) {
  const { file, label, strong, box } = props;
  return (
    <div style={{ position: "absolute", top: TOP, ...box }}>
      <div
        style={{
          position: "absolute",
          inset: 0,
          borderRadius: 30,
          overflow: "hidden",
          boxShadow: strong
            ? `0 0 0 5px ${AMBER}, 0 30px 80px rgba(0,0,0,.55)`
            : "0 20px 50px rgba(0,0,0,.45)",
        }}
      >
        <OffthreadVideo
          src={staticFile(file)}
          muted
          style={{ width: "100%", height: "100%", objectFit: "cover" }}
        />
      </div>
      <div style={{ position: "absolute", top: -78, left: 0, right: 0, textAlign: "center" }}>
        <span
          style={{
            ...TEXT,
            display: "inline-block",
            fontSize: strong ? 36 : 29,
            lineHeight: "62px",
            padding: "0 26px",
            borderRadius: 31,
            color: strong ? "#17130C" : CREAM,
            background: strong ? AMBER : "#3A342A",
          }}
        >
          {label}
        </span>
      </div>
    </div>
  );
}

/** The whole recording: what stayed, what was taken out, and where the video is. */
function Strip({ from, recorded, segments }: Props) {
  const now = useCurrentFrame() + from;
  const width = RIGHT - LEFT;
  const x = (source: number) => (source / recorded) * width;
  const index = segments.findIndex((s) => now >= s.at && now < s.at + s.frames);
  const own = segments[index];
  const last = segments[index - 1];
  if (!own) return null;
  const into = now - own.at;
  const here = own.source + into;
  // On a cut the mark runs over what was taken out, so the jump is seen.
  const head =
    last && now - from > into
      ? interpolate(into, [0, 9], [last.source + last.frames, here], {
          ...clamp,
          easing: Easing.inOut(Easing.cubic),
        })
      : here;
  return (
    <div style={{ position: "absolute", left: LEFT, top: 1494, width, height: 62 }}>
      <div
        style={{
          position: "absolute",
          inset: 0,
          borderRadius: 12,
          background: "repeating-linear-gradient(120deg,#39332A 0 6px,#262119 6px 14px)",
        }}
      />
      {segments.map((s) => (
        <div
          key={s.at}
          style={{
            position: "absolute",
            top: 0,
            bottom: 0,
            left: x(s.source),
            width: x(s.frames),
            borderRadius: 7,
            background: AMBER,
            opacity: s === own ? 1 : 0.5,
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
          left: x(head),
          borderRadius: 3,
          background: "white",
          boxShadow: "0 0 0 3px #17130C",
        }}
      />
    </div>
  );
}

export function BeforeAfter(props: Props) {
  const frame = useCurrentFrame();
  const kept = props.segments.reduce((sum, s) => sum + s.frames, 0);
  const seconds = (frames: number) => Math.round(frames / 30);
  const volume = (f: number) =>
    interpolate(f, [0, 2, props.frames - 9, props.frames - 1], [0, 1, 1, 0], clamp);
  // The first frame is already the cover: only the emphasis moves.
  const grow = interpolate(frame, [0, 14], [1.05, 1], {
    ...clamp,
    easing: Easing.out(Easing.cubic),
  });
  return (
    <AbsoluteFill
      style={{
        background: "radial-gradient(circle at 62% 42%,#3B2F1A 0%,#1B1610 58%,#120F0A 100%)",
      }}
    >
      <Audio src={staticFile("sound.wav")} volume={volume} />
      <div
        style={{
          position: "absolute",
          top: 138,
          left: LEFT,
          width: RIGHT - LEFT,
          textAlign: "center",
        }}
      >
        <div style={{ ...SERIF, fontSize: 88, lineHeight: 1, color: CREAM }}>Lo grabé así</div>
        <div
          style={{
            ...BOLD,
            fontSize: 72,
            lineHeight: 1.3,
            color: AMBER,
            transform: `scale(${grow})`,
          }}
        >
          y quedó así
        </div>
      </div>
      <Side
        file="before.mp4"
        label="Sin editar"
        box={{ left: LEFT, width: BEFORE.w, height: BEFORE.h }}
      />
      <Side
        file="after.mp4"
        label="Editado con IA"
        strong
        box={{ left: RIGHT - AFTER.w, width: AFTER.w, height: AFTER.h }}
      />
      <div style={{ position: "absolute", left: LEFT, top: 1062, width: BEFORE.w, color: CREAM }}>
        <div style={{ ...BOLD, fontSize: 82, lineHeight: 1, color: DIM }}>
          {seconds(props.recorded)} s
        </div>
        <div style={{ ...TEXT, fontSize: 32, marginTop: 10, color: DIM }}>de grabación</div>
        <div style={{ ...BOLD, fontSize: 116, lineHeight: 1, marginTop: 52, color: AMBER }}>
          {seconds(kept)} s
        </div>
        <div style={{ ...TEXT, fontSize: 32, marginTop: 12 }}>de video</div>
      </div>
      <Strip {...props} />
    </AbsoluteFill>
  );
}
