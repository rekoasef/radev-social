// A property ad built from the timeline: footage, voice, captions, titles and end card.

import type { CSSProperties } from "react";
import {
  AbsoluteFill,
  Audio,
  interpolate,
  OffthreadVideo,
  Sequence,
  spring,
  staticFile,
  useCurrentFrame,
  useVideoConfig,
} from "remotion";
import { loadFont } from "./font";
import timeline from "./timeline.json";

loadFont();
const FONT = "Hanken, sans-serif";
const WARM = "#ffc857";
const SHADOW = "0 4px 32px rgba(0,0,0,0.8), 0 2px 8px rgba(0,0,0,0.75)";
const clamp = { extrapolateLeft: "clamp", extrapolateRight: "clamp" } as const;

type Scene = (typeof timeline.scenes)[number] & {
  title?: string[];
  chips?: string[];
  end?: { title: string; cta: string };
};

function useIn(at = 0) {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  return spring({ frame: frame - at * fps, fps, config: { damping: 14, stiffness: 160 } });
}

const rise = (p: number): CSSProperties => ({
  opacity: Math.min(1, p),
  transform: `translateY(${(1 - p) * 50}px)`,
});

function Title({ lines }: { lines: string[] }) {
  const p = useIn(0.05);
  const single = lines.length === 1;
  return (
    <div
      style={{
        position: "absolute",
        top: 300,
        left: 60,
        right: 60,
        textAlign: "center",
        ...rise(p),
      }}
    >
      {lines.map((line, i) => (
        <div
          key={line}
          style={{
            fontFamily: FONT,
            fontWeight: 900,
            fontSize: single ? 150 : i === 0 ? 96 : 82,
            lineHeight: 1.15,
            letterSpacing: single ? 6 : 0,
            color: i === lines.length - 1 ? WARM : "white",
            textShadow: SHADOW,
          }}
        >
          {line}
        </div>
      ))}
    </div>
  );
}

/** Each chip enters when the voice names it. */
function Chip({ label, at }: { label: string; at: number }) {
  const p = useIn(at);
  return (
    <div
      style={{
        ...rise(p),
        fontFamily: FONT,
        fontWeight: 800,
        fontSize: 66,
        color: "#1c1a16",
        background: "rgba(255,255,255,0.94)",
        borderRadius: 999,
        padding: "18px 52px",
        boxShadow: "0 12px 34px rgba(0,0,0,0.28)",
      }}
    >
      {label}
    </div>
  );
}

const plain = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[^a-zA-Z0-9]/g, "")
    .toLowerCase();

/** Word-by-word captions in short groups, cut at punctuation. */
function Captions({ words }: { words: Scene["words"] }) {
  const { fps } = useVideoConfig();
  const t = useCurrentFrame() / fps;
  const groups: Scene["words"][] = [[]];
  for (const w of words) {
    const last = groups[groups.length - 1] as Scene["words"];
    last.push(w);
    if (last.length === 3 || /[.,?!]$/.test(w.word)) groups.push([]);
  }
  const shown = groups.filter((g) => g.length && (g[0]?.start ?? 0) <= t).pop() ?? groups[0];
  return (
    <div
      style={{
        position: "absolute",
        top: 1330,
        left: 60,
        right: 60,
        display: "flex",
        justifyContent: "center",
        flexWrap: "wrap",
        gap: "0 20px",
      }}
    >
      {shown?.map((w) => (
        <span
          key={`${w.start}-${w.word}`}
          style={{
            fontFamily: FONT,
            fontWeight: 900,
            fontSize: 76,
            color: t >= w.start && t < w.end + 0.08 ? WARM : "white",
            textShadow: SHADOW,
          }}
        >
          {w.word}
        </span>
      ))}
    </div>
  );
}

function EndCard({ title, cta }: { title: string; cta: string }) {
  const veil = useIn(0.3);
  const head = useIn(0.45);
  const button = useIn(1.0);
  return (
    <AbsoluteFill style={{ alignItems: "center" }}>
      <AbsoluteFill
        style={{
          background:
            "linear-gradient(180deg, rgba(10,20,10,0.78), rgba(10,20,10,0.25) 60%, rgba(10,20,10,0.6))",
          opacity: veil,
        }}
      />
      <div
        style={{
          ...rise(head),
          position: "absolute",
          top: 320,
          left: 70,
          right: 70,
          textAlign: "center",
          fontFamily: FONT,
          fontWeight: 900,
          fontSize: 104,
          lineHeight: 1.1,
          color: "white",
          textShadow: SHADOW,
        }}
      >
        {title}
      </div>
      <div
        style={{
          ...rise(button),
          position: "absolute",
          top: 1300,
          fontFamily: FONT,
          fontWeight: 900,
          fontSize: 66,
          color: "#1c1a16",
          background: WARM,
          borderRadius: 999,
          padding: "28px 68px",
        }}
      >
        {cta}
      </div>
    </AbsoluteFill>
  );
}

function SceneView({ scene, index }: { scene: Scene; index: number }) {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const zoom = interpolate(frame, [0, scene.frames], [1.0, 1.06], clamp);
  const flash = index === 0 ? 0 : interpolate(frame, [0, 5], [0.35, 0], clamp);
  // The axe and the fire keep their own sound.
  const natural = scene.clip === "c2" ? 0.7 : scene.clip === "c3" ? 0.55 : 0;
  const speech = Math.ceil((scene.audioTo - scene.audioFrom) * fps);
  return (
    <AbsoluteFill style={{ backgroundColor: "black" }}>
      <OffthreadVideo
        src={staticFile(`${scene.id}.mp4`)}
        volume={natural}
        muted={natural === 0}
        style={{ transform: `scale(${zoom})` }}
      />
      <AbsoluteFill
        style={{
          background:
            "linear-gradient(180deg, rgba(0,0,0,0.35), rgba(0,0,0,0) 30%, rgba(0,0,0,0) 62%, rgba(0,0,0,0.42))",
        }}
      />
      <Sequence durationInFrames={speech} layout="none">
        <Audio src={staticFile("voice.mp3")} trimBefore={Math.round(scene.audioFrom * fps)} />
      </Sequence>
      {scene.title ? <Title lines={scene.title} /> : null}
      {scene.chips ? (
        <div
          style={{
            position: "absolute",
            top: 280,
            left: 0,
            right: 0,
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            gap: 26,
          }}
        >
          {scene.chips.map((label, i) => {
            const key = plain(label).replace(/^\d+/, "");
            const said = scene.words.find((w) => plain(w.word) === key);
            return (
              <Chip key={label} label={label} at={said ? Math.max(0, said.start - 0.1) : i * 0.4} />
            );
          })}
        </div>
      ) : null}
      {/* The opening title already says the words. */}
      {scene.end ? (
        <EndCard {...scene.end} />
      ) : index === 0 ? null : (
        <Captions words={scene.words} />
      )}
      <AbsoluteFill style={{ background: "white", opacity: flash }} />
    </AbsoluteFill>
  );
}

export function Ad() {
  const { fps } = useVideoConfig();
  return (
    <AbsoluteFill style={{ backgroundColor: "black" }}>
      {(timeline.scenes as Scene[]).map((scene, index) => (
        <Sequence key={scene.id} from={Math.round(scene.at * fps)} durationInFrames={scene.frames}>
          <SceneView scene={scene} index={index} />
        </Sequence>
      ))}
      <Audio src={staticFile("bed.wav")} volume={0.2} />
    </AbsoluteFill>
  );
}
