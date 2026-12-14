import "@fontsource-variable/hanken-grotesk";
import {
  AbsoluteFill,
  Easing,
  interpolate,
  OffthreadVideo,
  Sequence,
  spring,
  staticFile,
  useCurrentFrame,
  useVideoConfig,
} from "remotion";
import {
  type Closing,
  ClosingCard,
  type Compare,
  CompareCards,
  HandCircle,
  type Mark,
  StepList,
  type Steps,
} from "./Graphics";

// The picture of an on-camera video (C0, ADR 0037): the person with a camera that gets closer, the
// filler over the words it shows, signs and captions. The sound is mixed apart (build.mts).

export type Cover = {
  src: string;
  from: number;
  frames: number;
  wide: boolean;
  focus: "left" | "center" | "right" | "sides";
  /** How it comes in: from the side after the person, a small zoom after another clip. */
  enter: "whip" | "zoom" | "flash";
  /** Something circled by hand inside the clip. */
  mark: Mark | null;
};
export type Caption = { text: string; from: number; to: number; strong: boolean };
export type CameraProps = {
  frames: number;
  person: string;
  face: { x: number; y: number };
  /** Where the camera changes its distance (frame) and how close it stays. */
  shots: { at: number; zoom: number; soft: boolean }[];
  covers: Cover[];
  captions: Caption[][];
  hook: { text: string; frames: number };
  signs: { text: string; from: number; frames: number }[];
  steps: Steps | null;
  compare: Compare | null;
  closing: Closing | null;
  accent: string;
};

const FONT = "'Hanken Grotesk Variable', sans-serif";
const clamp = { extrapolateLeft: "clamp", extrapolateRight: "clamp" } as const;
const OUTLINE = { WebkitTextStroke: "14px #0d0d0d", paintOrder: "stroke fill" } as const;

function Person({ person, face, shots, covers }: CameraProps) {
  const frame = useCurrentFrame();
  const { width, height, fps } = useVideoConfig();
  const index = shots.findLastIndex((s) => s.at <= frame);
  const shot = shots[index] ?? { at: 0, zoom: 1.4, soft: false };
  const before = shots[index - 1]?.zoom ?? shot.zoom;
  const since = frame - shot.at;
  // On a strong word the camera moves in (soft); on a cut it is already there.
  const arrive = shot.soft
    ? spring({ frame: since, fps, config: { damping: 17, stiffness: 190 } })
    : 1;
  const zoom = before + (shot.zoom - before) * arrive + (since / fps) * 0.018;
  const x = Math.min(0, Math.max(width * (1 - zoom), width / 2 - face.x * width * zoom));
  const y = Math.min(0, Math.max(height * (1 - zoom), height * 0.37 - face.y * height * zoom));
  // Back from a filler clip: it lands with a small push.
  const back = covers.find((c) => c.from + c.frames <= frame && frame < c.from + c.frames + 8);
  const land = back ? interpolate(frame - back.from - back.frames, [0, 8], [1.08, 1], clamp) : 1;
  return (
    <AbsoluteFill style={{ transform: `scale(${land})` }}>
      <OffthreadVideo
        muted
        src={staticFile(person)}
        style={{
          width,
          height,
          transformOrigin: "0 0",
          transform: `translate(${x}px, ${y}px) scale(${zoom})`,
        }}
      />
    </AbsoluteFill>
  );
}

function Filler({ cover }: { cover: Cover }) {
  const frame = useCurrentFrame();
  const { width } = useVideoConfig();
  const p = interpolate(frame, [0, 7], [0, 1], { ...clamp, easing: Easing.out(Easing.cubic) });
  const drift = 1 + 0.06 * (frame / Math.max(1, cover.frames));
  const scale = drift * (cover.enter === "whip" ? 1 : 1 + (1 - p) * 0.16);
  const video = (focus: string, key: string) => (
    <div key={key} style={{ flex: 1, overflow: "hidden", position: "relative" }}>
      <OffthreadVideo
        muted
        src={staticFile(cover.src)}
        style={{ width: "100%", height: "100%", objectFit: "cover", objectPosition: focus }}
      />
    </div>
  );
  const split = cover.wide && cover.focus === "sides";
  const side = cover.focus === "left" ? "12% 50%" : cover.focus === "right" ? "88% 50%" : "50% 50%";
  return (
    <AbsoluteFill
      style={{
        transform: `translateX(${cover.enter === "whip" ? (1 - p) * width : 0}px) scale(${scale})`,
        filter: `blur(${(1 - p) * (cover.enter === "whip" ? 14 : 6)}px) contrast(1.06) saturate(1.1)`,
        flexDirection: "column",
        gap: split ? 10 : 0,
        background: "#0d0d0d",
      }}
    >
      {split ? [video("4% 50%", "a"), video("96% 50%", "b")] : video(side, "a")}
      {cover.mark ? <HandCircle {...cover.mark} /> : null}
      {cover.enter === "flash" ? (
        <AbsoluteFill
          style={{ background: "white", opacity: interpolate(frame, [0, 6], [0.75, 0], clamp) }}
        />
      ) : null}
    </AbsoluteFill>
  );
}

function Captions({ captions, accent }: Pick<CameraProps, "captions" | "accent">) {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const group = captions.find((g) => {
    const first = g[0];
    const last = g.at(-1);
    return first && last && frame >= first.from && frame < last.to;
  });
  const first = group?.[0];
  if (!group || !first) return null;
  const pop = spring({ frame: frame - first.from, fps, config: { damping: 13, stiffness: 260 } });
  return (
    <div
      style={{
        position: "absolute",
        left: 60,
        right: 60,
        top: 1440,
        transform: `translateY(-50%) scale(${0.82 + 0.18 * pop})`,
        display: "flex",
        flexWrap: "wrap",
        justifyContent: "center",
        alignItems: "center",
        gap: "6px 22px",
        fontFamily: FONT,
        fontWeight: 900,
        textTransform: "uppercase",
        letterSpacing: "-0.02em",
        lineHeight: 1.06,
        color: "white",
      }}
    >
      {group.map((word) => {
        const now = frame >= word.from && frame < word.to;
        const hit = word.strong
          ? spring({ frame: frame - word.from, fps, config: { damping: 11, stiffness: 240 } })
          : 0;
        // The strong word lands on a box of the brand's color; the rest only light up.
        return (
          <span
            key={`${word.from}-${word.text}`}
            style={
              word.strong
                ? {
                    fontSize: 124,
                    padding: "2px 26px 10px",
                    borderRadius: 18,
                    background: frame >= word.from ? accent : "transparent",
                    transform: `scale(${0.86 + 0.14 * hit}) rotate(${-2 * hit}deg)`,
                    ...(frame >= word.from ? {} : OUTLINE),
                  }
                : { fontSize: 94, color: now ? "#ffd23f" : "white", ...OUTLINE }
            }
          >
            {word.text}
          </span>
        );
      })}
    </div>
  );
}

function Hook({ text, frames }: CameraProps["hook"]) {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const words = text.split(" ");
  const out = interpolate(frame, [frames - 7, frames], [1, 0], clamp);
  return (
    <div
      style={{
        position: "absolute",
        left: 70,
        right: 70,
        top: 250,
        display: "flex",
        flexWrap: "wrap",
        justifyContent: "center",
        gap: "0 26px",
        fontFamily: FONT,
        fontWeight: 900,
        fontSize: 132,
        lineHeight: 1.02,
        letterSpacing: "-0.03em",
        textTransform: "uppercase",
        color: "white",
        opacity: out,
        ...OUTLINE,
      }}
    >
      {words.map((word, i) => {
        const p = spring({ frame: frame - i * 3, fps, config: { damping: 12, stiffness: 210 } });
        return (
          <span
            // biome-ignore lint/suspicious/noArrayIndexKey: the words never change place
            key={i}
            style={{ transform: `translateY(${(1 - p) * 70}px) scale(${p})` }}
          >
            {word}
          </span>
        );
      })}
    </div>
  );
}

function Sign({ text, frames, accent }: { text: string; frames: number; accent: string }) {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const p = spring({ frame, fps, config: { damping: 15, stiffness: 190 } });
  const out = interpolate(frame, [frames - 8, frames], [0, 1], clamp);
  const [, number, label] = /^(\d+)[.:)]?\s*(.*)$/.exec(text) ?? [null, null, text];
  return (
    <div
      style={{
        position: "absolute",
        left: 0,
        top: 270,
        transform: `translateX(${-900 * (1 - p) - 900 * out}px)`,
        display: "flex",
        alignItems: "stretch",
        fontFamily: FONT,
        fontWeight: 900,
        fontSize: 76,
        letterSpacing: "-0.02em",
        textTransform: "uppercase",
      }}
    >
      {number ? (
        <span style={{ background: accent, color: "white", padding: "14px 34px 18px 60px" }}>
          {number}
        </span>
      ) : null}
      <span style={{ background: "#0d0d0d", color: "white", padding: "14px 40px 18px 34px" }}>
        {label}
      </span>
    </div>
  );
}

export function CameraVideo(props: CameraProps) {
  return (
    <AbsoluteFill style={{ background: "#0d0d0d" }}>
      <AbsoluteFill style={{ filter: "contrast(1.07) saturate(1.1)" }}>
        <Sequence durationInFrames={props.closing?.from ?? props.frames}>
          <Person {...props} />
        </Sequence>
      </AbsoluteFill>
      {props.covers.map((cover) => (
        <Sequence key={cover.from} from={cover.from} durationInFrames={cover.frames}>
          <Filler cover={cover} />
        </Sequence>
      ))}
      <AbsoluteFill
        style={{
          background:
            "linear-gradient(to bottom, rgba(0,0,0,.34), transparent 24%, transparent 55%, rgba(0,0,0,.42))",
        }}
      />
      <Sequence durationInFrames={props.hook.frames}>
        <Hook {...props.hook} />
      </Sequence>
      {props.signs.map((sign) => (
        <Sequence key={sign.from} from={sign.from} durationInFrames={sign.frames}>
          <Sign text={sign.text} frames={sign.frames} accent={props.accent} />
        </Sequence>
      ))}
      {props.compare ? <CompareCards {...props.compare} accent={props.accent} /> : null}
      {props.steps ? <StepList {...props.steps} accent={props.accent} /> : null}
      <Captions captions={props.captions} accent={props.accent} />
      {props.closing ? (
        <Sequence from={props.closing.from - 10}>
          <ClosingCard {...props.closing} accent={props.accent} />
        </Sequence>
      ) : null}
    </AbsoluteFill>
  );
}
