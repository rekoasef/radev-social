// Reusable pieces of a Lumus ad (taken from the first sample, Ad.tsx).
import type { ReactNode } from "react";
import {
  AbsoluteFill,
  continueRender,
  delayRender,
  Easing,
  Img,
  interpolate,
  spring,
  staticFile,
  useCurrentFrame,
  useVideoConfig,
} from "remotion";
import { usePhoneFit } from "./placement";

export const FPS = 30;
export const C = {
  bg: "#0b0b12",
  card: "#171620",
  line: "rgba(255,255,255,0.10)",
  text: "#f0edf7",
  soft: "#c8c4d7",
  dim: "#8f8b9e",
  accent: "#bdb4ff",
  violet: "#7c6dfa",
  red: "#ef4444",
  green: "#22c55e",
  peach: "#ffb86e",
  blue: "#3b82f6",
};
export const DISPLAY = "Hanken, sans-serif";
export const TEXT = "Geist, sans-serif";

const fonts = delayRender("fonts");
Promise.all(
  [
    ["Hanken", "hanken.woff2"],
    ["Geist", "geist.woff2"],
  ].map(async ([family, file]) => {
    const face = new FontFace(family as string, `url(${staticFile(file as string)})`, {
      weight: "100 900",
    });
    await face.load();
    document.fonts.add(face);
  }),
).then(() => continueRender(fonts));

// ── helpers ────────────────────────────────────────────────────────────────
export const useT = () => useCurrentFrame() / useVideoConfig().fps;
export const clamp = { extrapolateLeft: "clamp", extrapolateRight: "clamp" } as const;
export const ramp = (t: number, a: number, b: number, from = 0, to = 1) =>
  interpolate(t, [a, b], [from, to], { ...clamp, easing: Easing.bezier(0.16, 1, 0.3, 1) });
export const pop = (t: number, at: number, damping = 13, stiffness = 170) =>
  t < at
    ? 0
    : spring({ frame: (t - at) * FPS, fps: FPS, config: { damping, stiffness, mass: 0.7 } });
export const money = (n: number) => `$ ${Math.round(n).toLocaleString("es-AR")}`;

/** A scene: enters pushing from below with blur, leaves flying up. */
export function Scene({ from, to, children }: { from: number; to: number; children: ReactNode }) {
  const t = useT();
  if (t < from - 0.05 || t > to + 0.25) return null;
  const inn = from === 0 ? 1 : ramp(t, from - 0.05, from + 0.45);
  const out = interpolate(t, [to - 0.18, to + 0.12], [0, 1], {
    ...clamp,
    easing: Easing.in(Easing.cubic),
  });
  return (
    <AbsoluteFill
      style={{
        opacity: Math.min(inn * 1.4, 1 - out),
        transform: `translateY(${(1 - inn) * 260 - out * 220}px) scale(${1 + out * 0.08})`,
        filter: `blur(${(1 - inn) * 18 + out * 16}px)`,
      }}
    >
      {children}
    </AbsoluteFill>
  );
}

export type Word = { word: string; start: number; end: number };

/** The spoken sentence, word by word. `accent`: words to highlight, without punctuation. */
export function Headline({
  words,
  accent = [],
  top = 190,
  size = 92,
}: {
  words: Word[];
  accent?: string[];
  top?: number;
  size?: number;
}) {
  const t = useT();
  return (
    <div
      style={{
        position: "absolute",
        top,
        left: 70,
        right: 70,
        display: "flex",
        flexWrap: "wrap",
        justifyContent: "center",
        columnGap: size * 0.24,
        fontFamily: DISPLAY,
        fontWeight: 800,
        fontSize: size,
        lineHeight: 1.08,
        letterSpacing: "-0.025em",
        textAlign: "center",
        textShadow: "0 8px 40px rgba(0,0,0,0.75)",
      }}
    >
      {words.map((w) => {
        const p = pop(t, w.start - 0.06);
        const hot = accent.includes(w.word.replace(/[¿?.,]/g, ""));
        return (
          <span
            key={w.start}
            style={{
              display: "inline-block",
              opacity: Math.min(1, p * 1.5),
              transform: `translateY(${(1 - p) * 60}px) scale(${0.7 + 0.3 * p})`,
              color: hot ? C.accent : C.text,
            }}
          >
            {w.word}
          </span>
        );
      })}
    </div>
  );
}

export function Background({ alert = 0 }: { alert?: number }) {
  const t = useT();
  return (
    <AbsoluteFill style={{ background: C.bg, overflow: "hidden" }}>
      {[
        { x: 120, y: 300, r: 760, c: "189,180,255", a: 0.2, s: 0.7 },
        { x: 980, y: 900, r: 700, c: "124,109,250", a: 0.22, s: 0.5 },
        { x: 300, y: 1750, r: 800, c: "255,184,110", a: 0.08, s: 0.6 },
      ].map((g, i) => (
        <div
          key={g.c}
          style={{
            position: "absolute",
            left: g.x - g.r + Math.sin(t * g.s + i * 2) * 140,
            top: g.y - g.r + Math.cos(t * g.s + i) * 120,
            width: g.r * 2,
            height: g.r * 2,
            background: `radial-gradient(circle, rgba(${g.c},${g.a}) 0%, transparent 65%)`,
          }}
        />
      ))}
      <div
        style={{
          position: "absolute",
          inset: -120,
          backgroundImage:
            "linear-gradient(rgba(255,255,255,0.035) 2px, transparent 2px), linear-gradient(90deg, rgba(255,255,255,0.035) 2px, transparent 2px)",
          backgroundSize: "108px 108px",
          transform: `translateY(${(t * 34) % 108}px)`,
        }}
      />
      {Array.from({ length: 34 }, (_, i) => {
        const x = (i * 331) % 1080;
        const y = 1920 - ((i * 577 + t * (30 + (i % 7) * 16)) % 1980);
        return (
          <div
            // biome-ignore lint: fixed particles
            key={i}
            style={{
              position: "absolute",
              left: x,
              top: y,
              width: 4 + (i % 3) * 3,
              height: 4 + (i % 3) * 3,
              borderRadius: 99,
              background: C.accent,
              opacity: 0.12 + 0.2 * Math.abs(Math.sin(t * 1.4 + i)),
            }}
          />
        );
      })}
      <AbsoluteFill style={{ background: C.red, opacity: alert * 0.14 }} />
      <AbsoluteFill
        style={{
          background: "radial-gradient(ellipse at center, transparent 45%, rgba(0,0,0,0.65) 100%)",
        }}
      />
    </AbsoluteFill>
  );
}

export function Orb({
  x,
  y,
  size,
  glow = 1,
}: {
  x: number;
  y: number;
  size: number;
  glow?: number;
}) {
  const t = useT();
  return (
    <div
      style={{
        position: "absolute",
        left: x - size / 2,
        top: y - size / 2,
        width: size,
        height: size,
      }}
    >
      <div
        style={{
          position: "absolute",
          inset: -size * 0.45,
          background: "radial-gradient(circle, rgba(157,120,255,0.55) 0%, transparent 62%)",
          opacity: glow * (0.75 + 0.25 * Math.sin(t * 3)),
        }}
      />
      {[0, 1, 2].map((i) => {
        const k = (t * 0.45 + i / 3) % 1;
        return (
          <div
            key={i}
            style={{
              position: "absolute",
              inset: 0,
              borderRadius: "50%",
              border: `3px solid ${C.accent}`,
              transform: `scale(${0.8 + k * 0.9})`,
              opacity: (1 - k) * 0.35,
            }}
          />
        );
      })}
      <Img
        src={staticFile("lumus-orb.png")}
        style={{
          position: "absolute",
          width: size,
          height: size,
          transform: `translateY(${Math.sin(t * 2) * 12}px)`,
        }}
      />
    </div>
  );
}

export const SCREEN_W = 560;
export const SCREEN_H = (SCREEN_W * 844) / 390;
export const K = SCREEN_W / 390;

export function Tap({ x, y, at }: { x: number; y: number; at: number }) {
  const t = useT();
  const p = ramp(t, at, at + 0.55);
  if (t < at - 0.25 || t > at + 0.55) return null;
  return (
    <>
      <div
        style={{
          position: "absolute",
          left: x * K - 45,
          top: y * K - 45,
          width: 90,
          height: 90,
          borderRadius: 99,
          background: "rgba(255,255,255,0.45)",
          transform: `scale(${t < at ? ramp(t, at - 0.25, at, 1.5, 0.8) : 0.8 + p})`,
          opacity: t < at ? 0.7 : 1 - p,
        }}
      />
      <div
        style={{
          position: "absolute",
          left: x * K - 45,
          top: y * K - 45,
          width: 90,
          height: 90,
          borderRadius: 99,
          border: `5px solid ${C.accent}`,
          transform: `scale(${1 + p * 2.2})`,
          opacity: t < at ? 0 : 1 - p,
        }}
      />
    </>
  );
}

export function Phone({
  top = 610,
  transform,
  children,
}: {
  top?: number;
  transform: string;
  children: ReactNode;
}) {
  const phoneFit = usePhoneFit();
  return (
    <div style={{ position: "absolute", inset: 0, perspective: 2200, ...phoneFit }}>
      <div
        style={{
          position: "absolute",
          left: (1080 - SCREEN_W) / 2 - 18,
          top,
          padding: 18,
          borderRadius: 92,
          background: "linear-gradient(145deg,#3a3650,#15141d 40%,#0d0c13)",
          boxShadow: "0 60px 120px rgba(0,0,0,0.7), 0 0 130px rgba(124,109,250,0.35)",
          transform,
        }}
      >
        <div
          style={{
            position: "relative",
            width: SCREEN_W,
            height: SCREEN_H,
            borderRadius: 76,
            overflow: "hidden",
            background: C.bg,
          }}
        >
          {children}
        </div>
      </div>
    </div>
  );
}

export function BrandBar({ from, to }: { from: number; to: number }) {
  const t = useT();
  return (
    <div
      style={{
        position: "absolute",
        top: 70,
        width: "100%",
        display: "flex",
        justifyContent: "center",
        alignItems: "center",
        gap: 16,
        opacity: ramp(t, from, from + 0.5) * (1 - ramp(t, to - 0.3, to)),
      }}
    >
      <Img src={staticFile("lumus-orb.png")} style={{ width: 70, height: 70 }} />
      <div
        style={{
          fontFamily: DISPLAY,
          fontWeight: 600,
          fontSize: 36,
          letterSpacing: "0.18em",
          color: "#e4dfff",
        }}
      >
        LUMUS
      </div>
    </div>
  );
}

/** The end card. `words`: the closing sentence without "Lumus."; `cta`: second of "Probalo". */
export function Close({ at, words, cta }: { at: number; words: Word[]; cta: number }) {
  const t = useT();
  if (t < at - 0.15) return null;
  const flash = t >= at ? 1 - ramp(t, at, at + 0.75) : 0;
  const button = pop(t, cta);
  return (
    <AbsoluteFill>
      <div
        style={{ transform: `scale(${pop(t, at - 0.1, 11, 90)})`, transformOrigin: "540px 600px" }}
      >
        <Orb x={540} y={600} size={540} />
      </div>
      <AbsoluteFill
        style={{
          background:
            "radial-gradient(circle at 540px 600px, white, rgba(189,180,255,0.5) 30%, transparent 65%)",
          opacity: flash,
        }}
      />
      <div
        style={{
          position: "absolute",
          top: 920,
          width: "100%",
          display: "flex",
          justifyContent: "center",
          fontFamily: DISPLAY,
          fontWeight: 600,
          fontSize: 150,
          color: "#e4dfff",
          letterSpacing: "0.18em",
          paddingLeft: "0.18em",
        }}
      >
        {["L", "U", "M", "U", "S"].map((letter, i) => {
          const p = pop(t, at + 0.03 + i * 0.07);
          return (
            <span
              // biome-ignore lint/suspicious/noArrayIndexKey: a fixed word, its letters never move
              key={i}
              style={{
                display: "inline-block",
                opacity: p,
                transform: `translateY(${(1 - p) * 80}px)`,
              }}
            >
              {letter}
            </span>
          );
        })}
      </div>
      <Headline words={words} accent={["clara"]} top={1140} size={82} />
      <div
        style={{
          position: "absolute",
          top: 1330,
          width: "100%",
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          gap: 34,
        }}
      >
        <div
          style={{
            transform: `scale(${button * (1 + 0.025 * Math.sin(t * 6))})`,
            position: "relative",
            overflow: "hidden",
            background: C.text,
            color: C.bg,
            borderRadius: 99,
            padding: "34px 66px",
            fontFamily: DISPLAY,
            fontWeight: 800,
            fontSize: 62,
            boxShadow: "0 0 90px rgba(189,180,255,0.55)",
          }}
        >
          Probalo 30 días gratis
          <div
            style={{
              position: "absolute",
              top: 0,
              bottom: 0,
              width: 130,
              left: ((t * 520) % 1500) - 300,
              background:
                "linear-gradient(90deg, transparent, rgba(124,109,250,0.35), transparent)",
              transform: "skewX(-20deg)",
            }}
          />
        </div>
        <div
          style={{
            opacity: ramp(t, cta + 1.9, cta + 2.25),
            fontFamily: TEXT,
            fontSize: 40,
            color: C.soft,
          }}
        >
          Sin tarjeta · Cancelás cuando quieras
        </div>
        <div
          style={{
            transform: `scale(${pop(t, cta + 1.35)})`,
            fontFamily: TEXT,
            fontSize: 50,
            fontWeight: 700,
            color: C.accent,
          }}
        >
          gestorlumus.site
        </div>
      </div>
    </AbsoluteFill>
  );
}
