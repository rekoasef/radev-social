// P1 of ADR 0054: a hand-made sample of the «Panel» layout. Not part of the product.
import type { CSSProperties, ReactNode } from "react";
import {
  AbsoluteFill,
  Audio,
  Easing,
  Img,
  interpolate,
  OffthreadVideo,
  Sequence,
  spring,
  staticFile,
  useCurrentFrame,
  useVideoConfig,
} from "remotion";
import "../../../packages/video/src/render/edit-fonts";
import { COLOR_LOOKS, type ColorSettings, NATURAL_COLOR } from "../../../packages/video/src/color";
import { FootageColor, useFootageStyle } from "../../../packages/video/src/render/color";

export type Piece = { from: number; frames: number; source: number; panel: boolean };
export type PanelProps = {
  pieces: Piece[];
  /** Where the person's picture goes on each frame, in pixels, after `zoom`. */
  place: { x: number; y: number; zoom: number }[];
  /** The frame each word is said on. */
  said: Record<string, number>;
  frames: number;
};

const PANEL = 700;
const CREAM = "#f7f2e9";
const INK = "#15130f";
const ACCENT = "#ffc02e";
const clamp = { extrapolateLeft: "clamp", extrapolateRight: "clamp" } as const;
const TITLE: CSSProperties = { fontFamily: "Anton", textTransform: "uppercase", lineHeight: 1.12 };

const lit: ColorSettings = {
  ...NATURAL_COLOR,
  light: 45,
  contrast: 25,
  saturation: 15,
  temperature: 5,
};

/** What is said is done: looks go by on «filtros», and the light comes on with «luminosidad». */
function colorAt(frame: number, said: Record<string, number>): ColorSettings {
  const filters = said.filtros ?? 0;
  const light = said.luminosidad ?? 0;
  if (frame >= light) {
    const p = interpolate(frame - light, [0, 12], [0, 1], clamp);
    const over = interpolate(frame - light, [0, 8, 20], [0, 12, 0], clamp);
    return {
      ...NATURAL_COLOR,
      light: Math.round(lit.light * p + over),
      contrast: Math.round(lit.contrast * p),
      saturation: Math.round(lit.saturation * p),
      temperature: Math.round(lit.temperature * p),
    };
  }
  if (frame < filters) return NATURAL_COLOR;
  const looks = [
    COLOR_LOOKS.warm.color,
    COLOR_LOOKS.cold.color,
    { ...COLOR_LOOKS.vivid.color, saturation: 45 },
  ];
  const step = Math.floor((frame - filters) / 11);
  return looks[step] ?? NATURAL_COLOR;
}

/** How far down the panel is, from 0 to 1 (a little more when it lands). */
function useDown(props: PanelProps): number {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const start = props.pieces.find((p) => p.panel)?.from ?? 0;
  return spring({ frame: frame - start, fps, config: { damping: 18, stiffness: 150 } });
}

/** The picture goes down with the panel, never ahead of it: above it there is nothing. */
function usePlace(props: PanelProps) {
  const at = props.place[useCurrentFrame()] ?? { x: 0, y: 0, zoom: 1 };
  const edge = PANEL - (1 - useDown(props)) * (PANEL + 60);
  return { ...at, y: Math.min(at.y, Math.max(0, edge)) };
}

function Person({ props, sound }: { props: PanelProps; sound: boolean }) {
  const _frame = useCurrentFrame();
  const footage = useFootageStyle();
  const at = usePlace(props);
  return (
    <AbsoluteFill
      style={{
        transformOrigin: "0 0",
        transform: `translate(${at.x}px, ${at.y}px) scale(${at.zoom})`,
      }}
    >
      {props.pieces.map((p) => (
        <Sequence key={p.from} from={p.from} durationInFrames={p.frames}>
          <OffthreadVideo
            src={staticFile("person.mp4")}
            trimBefore={p.source}
            muted={!sound}
            style={footage({ width: "100%", height: "100%", objectFit: "cover" })}
          />
        </Sequence>
      ))}
    </AbsoluteFill>
  );
}

/** The person again, cut out, only where the panel is. */
function InFront({ props }: { props: PanelProps }) {
  const frame = useCurrentFrame();
  const piece = props.pieces.find((p) => frame >= p.from && frame < p.from + p.frames);
  const at = usePlace(props);
  if (!piece?.panel) return null;
  const mask = staticFile(`masks/${piece.source + frame - piece.from}.png`);
  return (
    <AbsoluteFill style={{ clipPath: `inset(0 0 ${1920 - PANEL - 60}px 0)` }}>
      <Img src={mask} style={{ position: "absolute", width: 1, height: 1, opacity: 0.001 }} />
      <AbsoluteFill
        style={{
          maskImage: `url("${mask}")`,
          maskRepeat: "no-repeat",
          maskSize: `${1080 * at.zoom}px ${1920 * at.zoom}px`,
          maskPosition: `${at.x}px ${at.y}px`,
          filter: "drop-shadow(0 0 14px rgba(21,19,15,.28))",
        }}
      >
        <Person props={props} sound={false} />
      </AbsoluteFill>
    </AbsoluteFill>
  );
}

/** A word that comes up from under its line, in focus as it arrives. */
function Word({ at, children, style }: { at: number; children: ReactNode; style?: CSSProperties }) {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const p = spring({ frame: frame - at, fps, config: { damping: 15, stiffness: 190 } });
  return (
    <span
      style={{
        display: "inline-block",
        opacity: interpolate(frame - at, [0, 5], [0, 1], clamp),
        filter: `blur(${interpolate(frame - at, [0, 6], [10, 0], clamp)}px)`,
        transform: `translateY(${(1 - p) * 46}px)`,
        ...style,
      }}
    >
      {children}
    </span>
  );
}

function Hook({ said }: { said: Record<string, number> }) {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const at = said.probar ?? 0;
  const land = spring({ frame: frame - at, fps, config: { damping: 11, stiffness: 230 } });
  return (
    <AbsoluteFill>
      <AbsoluteFill
        style={{
          background: "linear-gradient(transparent 45%, rgba(0,0,0,.55) 68%, transparent 95%)",
        }}
      />
      <div
        style={{ ...TITLE, position: "absolute", top: 1130, width: "100%", textAlign: "center" }}
      >
        <div style={{ color: "white", fontSize: 104, wordSpacing: "0.12em" }}>
          <Word at={0}>Hoy</Word> <Word at={said.vamos ?? 0}>vamos</Word>{" "}
          <Word at={said.a ?? 0}>a</Word>
        </div>
        <div
          style={{
            color: ACCENT,
            fontSize: 250,
            lineHeight: 1.05,
            opacity: interpolate(frame - at, [0, 4], [0, 1], clamp),
            transform: `scale(${1.35 - 0.35 * land})`,
            textShadow: `0 0 ${70 * land}px rgba(255,192,46,.65)`,
          }}
        >
          Probar
        </div>
      </div>
    </AbsoluteFill>
  );
}

/** Scene 1: the title, with its strong word on the accent. */
function Title({ said, until }: { said: Record<string, number>; until: number }) {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const out = interpolate(frame, [until - 7, until], [0, 1], {
    ...clamp,
    easing: Easing.in(Easing.quad),
  });
  const at = said.editor ?? 0;
  const p = spring({ frame: frame - at, fps, config: { damping: 14, stiffness: 200 } });
  return (
    <div
      style={{
        ...TITLE,
        position: "absolute",
        top: 104,
        width: "100%",
        textAlign: "center",
        color: INK,
        opacity: 1 - out,
        transform: `translateY(${-out * 60}px)`,
      }}
    >
      <div style={{ fontSize: 92, wordSpacing: "0.1em" }}>
        <Word at={said.cómo ?? 0}>Cómo</Word> <Word at={said.funciona ?? 0}>funciona</Word>
      </div>
      <div
        style={{ fontSize: 158, display: "flex", justifyContent: "center", gap: 34, marginTop: 6 }}
      >
        <Word at={said.mi ?? 0}>Mi</Word>
        <span style={{ position: "relative", padding: "0 30px" }}>
          <span
            style={{
              position: "absolute",
              inset: "6px 0",
              borderRadius: 26,
              background: ACCENT,
              transformOrigin: "0 50%",
              transform: `scaleX(${p})`,
            }}
          />
          <Word at={at + 2} style={{ position: "relative" }}>
            editor
          </Word>
        </span>
      </div>
    </div>
  );
}

type Card = {
  label: string;
  at: number;
  icon: (p: number, frame: number, color: string) => ReactNode;
};
const line = (color: string) =>
  ({
    stroke: color,
    strokeWidth: 9,
    strokeLinecap: "round",
    strokeLinejoin: "round",
    fill: "none",
  }) as const;

const ICONS = {
  captions: (p: number, frame: number, color: string) => {
    const grow = (from: number) => interpolate(p, [from, from + 0.4], [0, 1], clamp);
    return (
      <g {...line(color)}>
        <rect x={8} y={20} width={104} height={80} rx={18} />
        {[
          [28, 60, 56, 0.1],
          [70, 60, 92, 0.3],
          [28, 80, 44, 0.45],
          [58, 80, 92, 0.6],
        ].map(([x = 0, y, to = 0, from = 0]) =>
          grow(from) > 0 ? (
            <path key={`${x}-${y}`} d={`M${x} ${y}H${x + (to - x) * grow(from)}`} />
          ) : null,
        )}
        <circle cx={98} cy={34} r={frame % 20 < 10 ? 2 : 0} fill={color} />
      </g>
    );
  },
  sliders: (p: number, frame: number, color: string) => (
    <g {...line(color)}>
      {[28, 60, 92].map((y, i) => {
        const x = 60 + 30 * p * Math.sin(frame / 7 + i * 2.1);
        return (
          <g key={y}>
            <path d={`M10 ${y}H110`} opacity={0.45} />
            <circle cx={x} cy={y} r={11} fill={color} />
          </g>
        );
      })}
    </g>
  ),
  sun: (p: number, frame: number, color: string) => (
    <g {...line(color)}>
      <circle cx={60} cy={60} r={14 + 9 * p} fill={color} />
      <g transform={`rotate(${frame * 1.2} 60 60)`}>
        {Array.from({ length: 8 }, (_, i) => (
          <path
            key={`ray-${i * 45}`}
            d={`M60 ${26 - 2 * p}V${26 - 14 * p}`}
            transform={`rotate(${i * 45} 60 60)`}
          />
        ))}
      </g>
    </g>
  ),
};

/** Scene 2: each card comes in when it is named, never before, and the others make room for it. */
function Cards({ cards }: { cards: Card[] }) {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const current = cards.findLastIndex((c) => frame >= c.at);
  return (
    <>
      {cards.map((card, i) => {
        if (frame < card.at) return null;
        const on = spring({ frame: frame - card.at, fps, config: { damping: 12, stiffness: 210 } });
        // Half a place to the left for each one that comes after.
        const after = cards
          .slice(1)
          .reduce(
            (sum, c) =>
              sum + spring({ frame: frame - c.at, fps, config: { damping: 18, stiffness: 170 } }),
            0,
          );
        const active = i === current;

        return (
          <div
            key={card.label}
            style={{
              position: "absolute",
              left: 386 + i * 332 - after * 166,
              top: 122,
              width: 308,
              height: 330,
              borderRadius: 40,
              background: active ? ACCENT : "white",
              border: `5px solid ${ACCENT}`,
              boxShadow: "0 18px 44px rgba(120,90,20,.22)",
              opacity: interpolate(frame - card.at, [0, 4], [0, 1], clamp),
              transform: `translateY(${(1 - on) * 110}px) scale(${active ? 0.7 + 0.34 * on : 1})`,
              zIndex: active ? 2 : 1,
              display: "flex",
              flexDirection: "column",
              alignItems: "center",
              justifyContent: "center",
              gap: 20,
            }}
          >
            <svg width={158} height={158} viewBox="0 0 120 120" aria-hidden="true">
              {card.icon(interpolate(frame - card.at, [2, 16], [0, 1], clamp), frame, INK)}
            </svg>
            <span style={{ ...TITLE, fontSize: 50, color: INK, lineHeight: 1 }}>{card.label}</span>
          </div>
        );
      })}
    </>
  );
}

/** The captions, only when they are what is being talked about. */
function Captions({ said, until }: { said: Record<string, number>; until: number }) {
  const frame = useCurrentFrame();
  if (frame < (said.todos ?? 0) || frame >= until) return null;
  return (
    <div
      style={{
        position: "absolute",
        top: 1300,
        width: "100%",
        textAlign: "center",
        fontFamily: "Montserrat",
        fontWeight: 600,
        fontSize: 74,
        color: "white",
        textShadow: "0 4px 22px rgba(0,0,0,.7)",
        opacity: interpolate(frame, [until - 5, until], [1, 0], clamp),
      }}
    >
      <Word at={said.todos ?? 0}>todos</Word> <Word at={said.los ?? 0}>los</Word>{" "}
      <Word
        at={said.subtítulos ?? 0}
        style={{
          background: ACCENT,
          color: INK,
          borderRadius: 18,
          padding: "0 24px",
          textShadow: "none",
        }}
      >
        subtítulos
      </Word>
    </div>
  );
}

export function Panel(props: PanelProps) {
  const frame = useCurrentFrame();
  const { said } = props;
  const start = props.pieces.find((p) => p.panel)?.from ?? 0;
  // The title stays until there is something else to show: the panel is never empty.
  const cards = said.subtítulos ?? 0;
  const down = useDown(props);
  const glow = 50 + 22 * Math.sin(frame / 38);
  return (
    <AbsoluteFill style={{ background: "black" }}>
      <FootageColor color={colorAt(frame, said)}>
        <Person props={props} sound />
        {frame < start ? <Hook said={said} /> : null}
        <div
          style={{
            position: "absolute",
            width: "100%",
            height: PANEL,
            overflow: "hidden",
            transform: `translateY(${-(1 - down) * (PANEL + 60)}px)`,
            background: `radial-gradient(ellipse 62% 70% at ${glow}% 62%, rgba(255,192,46,.34), transparent), ${CREAM}`,
            // It bounces a little when it lands: more of it above, so nothing shows.
            boxShadow: `0 14px 50px rgba(0,0,0,.35), 0 -80px 0 ${CREAM}`,
          }}
        >
          {frame < cards ? <Title said={said} until={cards} /> : null}
          {frame >= cards ? (
            <Cards
              cards={[
                { label: "Subtítulos", at: said.subtítulos ?? 0, icon: ICONS.captions },
                { label: "Filtros", at: said.filtros ?? 0, icon: ICONS.sliders },
                { label: "Luminosidad", at: said.luminosidad ?? 0, icon: ICONS.sun },
              ]}
            />
          ) : null}
        </div>
        <InFront props={props} />
      </FootageColor>
      <Captions said={said} until={props.pieces[3]?.from ?? 0} />
      <Audio
        src={staticFile("music.wav")}
        volume={(f) => 0.16 * Math.min(1, (props.frames - f) / 15)}
      />
      <Audio src={staticFile("effects.wav")} volume={0.6} />
    </AbsoluteFill>
  );
}
