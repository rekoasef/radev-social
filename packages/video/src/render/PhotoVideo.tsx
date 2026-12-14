import "@fontsource-variable/inter-tight";
import type { VideoStyle } from "@radev/core";
import {
  AbsoluteFill,
  Audio,
  Img,
  interpolate,
  Sequence,
  staticFile,
  useCurrentFrame,
  useVideoConfig,
} from "remotion";
import type { Graphic } from "../script";
import { PHOTO_SIZE, type PhotoFormat, place, showsWhole, type View } from "./framing";
import { GraphicView } from "./graphics";
import { Karaoke } from "./karaoke";
import { type StyleLook, styleLook } from "./styles";

/** La voz de una escena: su WAV (relativo a la carpeta pública), sus palabras con tiempos y sus cuadros. */
export type SceneVoice = {
  audio: string;
  words: { word: string; start: number; end: number }[];
  frames: number;
};

// Prototipo de formato "imágenes reales": una foto o documento de archivo por escena, con zoom lento
// (Ken Burns), subtítulos de la voz y el crédito de la imagen. Las imágenes se acreditan siempre.
export type { PhotoFormat, View };
export { PHOTO_SIZE };
export type Shot = {
  voice: number;
  image: string;
  /** alto / ancho de la imagen */
  aspect: number;
  from: View;
  to: View;
  credit: string;
  /** La foto entera sobre un fondo desenfocado, en vez de cubrir el cuadro (ver `showsWhole`). */
  whole?: boolean;
  highlight?: string[];
  graphics?: Graphic[];
  /** La opinión del operador: lleva el cartel «Opinión» (ADR 0031). */
  opinion?: boolean;
  /** Cola después de la voz, en segundos. */
  tail?: number;
  /** La primera escena de un capítulo de un video largo lleva su cartel (ADR 0034). */
  chapter?: { n: number; title: string };
};
export type PhotoVideoProps = {
  voices: SceneVoice[];
  shots: Shot[];
  format?: PhotoFormat;
  /** The editing style (ADR 0040); without it, Archivo. */
  style?: VideoStyle;
};

// Karaoke y crédito según el formato: en 16:9 los subtítulos van arriba y más chicos.
const LAYOUT = {
  "9x16": {
    karaoke: { top: 286, maxWidth: 940, fontSize: 60 },
    creditBottom: 150,
    creditSize: 30,
    creditSide: 48,
    // under the apps' top bar, above the subtitles
    opinion: { top: 196, left: 70, fontSize: 34 },
  },
  "16x9": {
    karaoke: { top: 56, maxWidth: 1500, fontSize: 52 },
    creditBottom: 36,
    creditSize: 24,
    creditSide: 60,
    // bottom left, above the credit: wide subtitles take the top
    opinion: { bottom: 84, left: 60, fontSize: 28 },
  },
} as const;

type SceneShot = Pick<
  Shot,
  "image" | "aspect" | "from" | "to" | "credit" | "whole" | "highlight" | "graphics" | "opinion"
>;

/**
 * Lo que se ve de una escena en un momento: la foto (cubriendo el cuadro, o entera sobre una copia
 * desenfocada), la viñeta, los gráficos, los subtítulos y el crédito. Lo usan el video y el cuadro
 * fijo de cada escena (`FrameStill`), así el cuadro es lo mismo que va a salir.
 */
export function SceneLayers({
  shot,
  format,
  k,
  words,
  t,
  graphicTime,
  look,
}: {
  shot: SceneShot;
  format: PhotoFormat;
  /** 0 = encuadre `from`, 1 = `to`. */
  k: number;
  words: SceneVoice["words"];
  /** Segundo de la escena, para los subtítulos. */
  t: number;
  /** El segundo en que se dibuja cada gráfico; null: no se dibuja. */
  graphicTime: (g: Graphic) => number | null;
  look: StyleLook;
}) {
  const lay = LAYOUT[format];
  const whole = showsWhole(shot.from, shot.to, shot.aspect, format, shot.whole);
  const a = place(shot.from, shot.aspect, format, whole);
  const b = place(shot.to, shot.aspect, format, whole);
  const mix = (p: number, q: number) => p + (q - p) * k;
  return (
    <>
      {whole && (
        <Img
          src={staticFile(shot.image)}
          style={{
            position: "absolute",
            inset: 0,
            width: "100%",
            height: "100%",
            objectFit: "cover",
            transform: "scale(1.15)",
            filter: "blur(48px) brightness(0.42) saturate(0.85)",
          }}
        />
      )}
      <Img
        src={staticFile(shot.image)}
        style={{
          position: "absolute",
          width: mix(a.dw, b.dw),
          height: mix(a.dh, b.dh),
          left: mix(a.left, b.left),
          top: mix(a.top, b.top),
          filter: look.photo.filter,
          boxShadow: whole ? "0 20px 60px rgba(0,0,0,0.6)" : undefined,
        }}
      />
      {look.photo.tint && (
        <AbsoluteFill
          style={{ background: look.photo.tint.color, mixBlendMode: look.photo.tint.blend }}
        />
      )}
      {/* viñeta y degradados para que se lean los subtítulos y el crédito */}
      <AbsoluteFill style={{ background: look.shade }} />
      {(shot.graphics ?? []).map((g, i) => {
        const at = graphicTime(g);
        return at === null ? null : (
          // biome-ignore lint/suspicious/noArrayIndexKey: el orden de los gráficos es fijo
          <GraphicView key={i} g={g} t={at} words={words} format={format} look={look.panel} />
        );
      })}
      {shot.opinion && (
        <div
          style={{
            position: "absolute",
            ...lay.opinion,
            padding: "8px 22px",
            borderRadius: 999,
            background: look.badge.background,
            color: look.badge.color,
            fontFamily: "'Inter Tight Variable', sans-serif",
            fontWeight: 800,
            letterSpacing: "0.08em",
            textTransform: "uppercase",
            boxShadow: "0 6px 20px rgba(0,0,0,0.5)",
          }}
        >
          Opinión
        </div>
      )}
      <Karaoke
        words={words}
        highlight={shot.highlight ?? []}
        t={t}
        {...lay.karaoke}
        look={look.captions}
      />
      <div
        style={{
          position: "absolute",
          left: lay.creditSide,
          right: lay.creditSide,
          bottom: lay.creditBottom,
          fontFamily: "'Inter Tight Variable', sans-serif",
          fontSize: lay.creditSize,
          fontWeight: 600,
          color: "rgba(255,255,255,0.78)",
          textShadow: "0 2px 8px rgba(0,0,0,0.9)",
        }}
      >
        {shot.credit}
      </div>
    </>
  );
}

const framesOf = (shot: Shot, voice: SceneVoice) =>
  voice.frames + Math.round((shot.tail ?? 0) * 30);

/** Frames of a scene's entrance (ADR 0040): the fade from black and the flash. */
export const ENTRANCE_FRAMES = { fade: 8, flash: 7 } as const;

function PhotoScene({
  shot,
  voice,
  format,
  look,
  first,
}: {
  shot: Shot;
  voice: SceneVoice;
  format: PhotoFormat;
  look: StyleLook;
  /** The video's first scene always fades in from black. */
  first: boolean;
}) {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const k = interpolate(frame, [0, framesOf(shot, voice)], [0, 1], {
    extrapolateRight: "clamp",
    easing: look.motion === "smooth" ? (x) => x * x * (3 - 2 * x) : (x) => x,
  });
  const entrance = first ? "fade" : look.entrance;
  const fade =
    entrance === "fade"
      ? interpolate(frame, [0, ENTRANCE_FRAMES.fade], [0, 1], { extrapolateRight: "clamp" })
      : 1;
  const flash =
    entrance === "flash"
      ? interpolate(frame, [0, ENTRANCE_FRAMES.flash], [0.85, 0], { extrapolateRight: "clamp" })
      : 0;
  return (
    <AbsoluteFill style={{ background: look.background, overflow: "hidden", opacity: fade }}>
      <SceneLayers
        shot={shot}
        format={format}
        k={k}
        words={voice.words}
        t={frame / fps}
        graphicTime={() => frame / fps}
        look={look}
      />
      {shot.chapter && (
        <ChapterCard chapter={shot.chapter} t={frame / fps} format={format} look={look} />
      )}
      {flash > 0 && <AbsoluteFill style={{ background: "#FFFFFF", opacity: flash }} />}
      {voice.audio ? <Audio src={staticFile(voice.audio)} /> : null}
    </AbsoluteFill>
  );
}

/** When the chapter card shows, in seconds of its first scene. */
export const CHAPTER_CARD = { from: 0.3, until: 3.8, fade: 0.4 } as const;

/**
 * The chapter's card (ADR 0034): number and title, top right in 16:9, where no graphic goes (they
 * take the left column). Over the first seconds of the chapter, without adding time.
 */
export function ChapterCard({
  chapter,
  t,
  format,
  look,
}: {
  chapter: { n: number; title: string };
  t: number;
  format: PhotoFormat;
  look: StyleLook;
}) {
  const { from, until, fade } = CHAPTER_CARD;
  const k = interpolate(t, [from, from + fade, until - fade, until], [0, 1, 1, 0], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });
  if (k <= 0) return null;
  const wide = format === "16x9";
  return (
    <div
      style={{
        position: "absolute",
        right: wide ? 80 : 70,
        top: wide ? 190 : 420,
        ...(wide ? { maxWidth: 640 } : { left: 70 }),
        opacity: k,
        transform: `translateX(${(1 - k) * 40}px)`,
        background: look.panel.background,
        borderRight: `10px solid ${look.badge.background}`,
        borderRadius: look.panel.radius,
        padding: wide ? "22px 32px" : "26px 36px",
        textAlign: "right",
        fontFamily: "'Inter Tight Variable', sans-serif",
        boxShadow: "0 10px 40px rgba(0,0,0,0.5)",
      }}
    >
      <div
        style={{
          color: look.badge.background,
          fontSize: wide ? 26 : 32,
          fontWeight: 800,
          letterSpacing: "0.14em",
          textTransform: "uppercase",
        }}
      >
        Capítulo {chapter.n}
      </div>
      <div
        style={{
          color: look.panel.text,
          fontSize: wide ? 52 : 64,
          fontWeight: 800,
          lineHeight: 1.05,
          marginTop: 6,
          textWrap: "balance",
        }}
      >
        {chapter.title}
      </div>
    </div>
  );
}

export const photoFrames = ({ voices, shots }: PhotoVideoProps) =>
  shots.reduce(
    (sum, s) => sum + (voices[s.voice] ? framesOf(s, voices[s.voice] as SceneVoice) : 0),
    0,
  );

export const PhotoVideo = ({ voices, shots, format = "9x16", style }: PhotoVideoProps) => {
  const look = styleLook(style);
  let from = 0;
  return (
    <AbsoluteFill style={{ background: "#000" }}>
      {shots.map((shot, i) => {
        const voice = voices[shot.voice];
        if (!voice) return null;
        const start = from;
        const frames = framesOf(shot, voice);
        from += frames;
        return (
          // biome-ignore lint/suspicious/noArrayIndexKey: el orden de los planos es fijo
          <Sequence key={i} from={start} durationInFrames={frames}>
            <PhotoScene shot={shot} voice={voice} format={format} look={look} first={i === 0} />
          </Sequence>
        );
      })}
    </AbsoluteFill>
  );
};
