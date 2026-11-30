import type { ReactNode } from "react";
import {
  AbsoluteFill,
  Audio,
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
import { type Placement, PlacementProvider, Stage, usePhoneFit } from "./placement";
import voice from "./voice.json";

export const FPS = 30;
export const DURATION = Math.round(23.2 * FPS);
/** The voice starts a beat after the picture. */
const LEAD = 0;

const C = {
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
const DISPLAY = "Hanken, sans-serif";
const TEXT = "Geist, sans-serif";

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
const useT = () => useCurrentFrame() / useVideoConfig().fps;
const clamp = { extrapolateLeft: "clamp", extrapolateRight: "clamp" } as const;
const ramp = (t: number, a: number, b: number, from = 0, to = 1) =>
  interpolate(t, [a, b], [from, to], { ...clamp, easing: Easing.bezier(0.16, 1, 0.3, 1) });
const pop = (t: number, at: number, damping = 13, stiffness = 170) =>
  t < at
    ? 0
    : spring({ frame: (t - at) * FPS, fps: FPS, config: { damping, stiffness, mass: 0.7 } });
const money = (n: number) => `$ ${Math.round(n).toLocaleString("es-AR")}`;

/** A scene: enters pushing from below with blur, leaves flying up. */
function Scene({ from, to, children }: { from: number; to: number; children: ReactNode }) {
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

/** The spoken sentence, word by word at the time of each word. */
function Headline({
  first,
  last,
  accent = [],
  top = 190,
  size = 92,
}: {
  first: number;
  last: number;
  accent?: number[];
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
      {voice.words.slice(first, last + 1).map((w, i) => {
        const at = w.start + LEAD - 0.06;
        const p = pop(t, at);
        const hot = accent.includes(first + i);
        return (
          <span
            key={`${w.word}-${w.start}`}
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

function Background() {
  const t = useT();
  const alert = ramp(t, 10.9, 11.2) * (1 - ramp(t, 12.0, 12.4));
  const hook = 1 - ramp(t, 2.1, 2.6);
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
      <AbsoluteFill style={{ background: C.red, opacity: alert * 0.14 + hook * 0.05 }} />
      <AbsoluteFill
        style={{
          background: "radial-gradient(ellipse at center, transparent 45%, rgba(0,0,0,0.65) 100%)",
        }}
      />
    </AbsoluteFill>
  );
}

function Orb({ x, y, size, glow = 1 }: { x: number; y: number; size: number; glow?: number }) {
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

// ── 1 · the hook ───────────────────────────────────────────────────────────
const LEAKS = [
  ["Alquiler", "- $ 520.000", 50, 690],
  ["Supermercado", "- $ 58.000", 710, 700],
  ["Netflix", "- $ 15.000", 90, 1400],
  ["Café", "- $ 33.000", 720, 1290],
  ["Almuerzo", "- $ 37.000", 420, 1470],
  ["Prepaga", "- $ 98.000", 540, 1160],
  ["Spotify", "- $ 6.000", 100, 1150],
] as const;

function Hook() {
  const t = useT();
  const salary = interpolate(t, [0.1, 2.1], [2346000, 0], {
    ...clamp,
    easing: Easing.in(Easing.quad),
  });
  const shake = t > 0.84 && t < 1.15 ? Math.sin(t * 95) * 10 * (1.15 - t) * 3 : 0;
  return (
    <Scene from={0} to={2.3}>
      <Headline first={0} last={2} top={230} size={150} accent={[2]} />
      <Headline first={3} last={10} top={430} size={94} accent={[10]} />
      <div
        style={{
          position: "absolute",
          top: 860,
          width: "100%",
          textAlign: "center",
          transform: `translateX(${shake}px)`,
        }}
      >
        <div style={{ fontFamily: TEXT, fontSize: 38, letterSpacing: "0.22em", color: C.dim }}>
          TU SUELDO
        </div>
        <div
          style={{
            fontFamily: DISPLAY,
            fontWeight: 800,
            fontSize: 168,
            fontVariantNumeric: "tabular-nums",
            color: salary < 900000 ? C.red : C.text,
            textShadow: "0 0 70px rgba(239,68,68,0.35)",
          }}
        >
          {money(salary)}
        </div>
      </div>
      {LEAKS.map(([name, amount, x, y], i) => {
        const at = 0.25 + i * 0.22;
        const p = pop(t, at);
        const age = Math.max(0, t - at);
        return (
          <div
            key={name}
            style={{
              position: "absolute",
              left: x,
              top: y + age * age * 45,
              transform: `scale(${p}) rotate(${(i % 2 ? 1 : -1) * (4 + age * 5)}deg)`,
              padding: "18px 30px",
              borderRadius: 28,
              background: "rgba(29,27,40,0.92)",
              border: `2px solid ${C.line}`,
              fontFamily: TEXT,
              boxShadow: "0 20px 50px rgba(0,0,0,0.5)",
            }}
          >
            <div style={{ color: C.soft, fontSize: 30 }}>{name}</div>
            <div style={{ color: C.red, fontSize: 42, fontWeight: 700 }}>{amount}</div>
          </div>
        );
      })}
    </Scene>
  );
}

// ── 2 · the phone ──────────────────────────────────────────────────────────
const SCREEN_W = 560;
const SCREEN_H = (SCREEN_W * 844) / 390;
const K = SCREEN_W / 390;

function Tap({ x, y, at }: { x: number; y: number; at: number }) {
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

function PhoneScene() {
  const t = useT();
  const phoneFit = usePhoneFit();
  const rise = pop(t, 2.3, 16, 90);
  const sheet = ramp(t, 3.2, 3.65);
  const screen =
    t < 4.0
      ? "form0"
      : t < 4.18
        ? "form1"
        : t < 4.36
          ? "form2"
          : t < 4.54
            ? "form3"
            : t < 5.15
              ? "form4"
              : "form5";
  const saved = ramp(t, 5.65, 5.95);
  const zoom = ramp(t, 3.7, 4.2) * (1 - ramp(t, 5.4, 5.8));
  const chip = pop(t, 5.75);
  return (
    <Scene from={2.3} to={6.25}>
      <Headline first={11} last={20} accent={[12, 17]} size={82} top={170} />
      <div style={{ position: "absolute", inset: 0, perspective: 2200, ...phoneFit }}>
        <div
          style={{
            position: "absolute",
            left: (1080 - SCREEN_W) / 2 - 18,
            top: 610,
            padding: 18,
            borderRadius: 92,
            background: "linear-gradient(145deg,#3a3650,#15141d 40%,#0d0c13)",
            boxShadow: "0 60px 120px rgba(0,0,0,0.7), 0 0 130px rgba(124,109,250,0.35)",
            transform: `translateY(${(1 - rise) * 1300 - zoom * 130}px) rotateY(${ramp(t, 2.3, 3.6, -34, -7) + Math.sin(t * 1.3) * 3}deg) rotateX(${ramp(t, 2.3, 3.6, 18, 3)}deg) scale(${1 + zoom * 0.14})`,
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
            <Img
              src={staticFile("gastos.png")}
              style={{ width: SCREEN_W, position: "absolute", top: 0 }}
            />
            <AbsoluteFill style={{ background: "black", opacity: sheet * 0.55 * (1 - saved) }} />
            <Img
              src={staticFile(`${screen}.png`)}
              style={{
                width: SCREEN_W,
                position: "absolute",
                top: (1 - sheet) * SCREEN_H + saved * SCREEN_H,
                opacity: sheet > 0 ? 1 : 0,
              }}
            />
            <Tap x={195} y={790} at={3.15} />
            <Tap x={176} y={611} at={5.15} />
            <Tap x={286} y={802} at={5.55} />
            <AbsoluteFill
              style={{
                background:
                  "linear-gradient(115deg, transparent 35%, rgba(255,255,255,0.09) 47%, transparent 58%)",
                transform: `translateX(${ramp(t, 2.6, 4.2, -600, 700)}px)`,
              }}
            />
          </div>
        </div>
      </div>
      <div
        style={{
          position: "absolute",
          top: 1130,
          left: 150,
          right: 150,
          transform: `scale(${chip}) rotate(-3deg)`,
          background: C.text,
          color: C.bg,
          borderRadius: 44,
          padding: "34px 40px",
          display: "flex",
          alignItems: "center",
          gap: 28,
          boxShadow: "0 40px 90px rgba(0,0,0,0.65)",
          fontFamily: TEXT,
        }}
      >
        <div
          style={{
            width: 96,
            height: 96,
            borderRadius: 99,
            background: C.green,
            color: "white",
            fontSize: 60,
            display: "grid",
            placeItems: "center",
            fontWeight: 800,
          }}
        >
          ✓
        </div>
        <div>
          <div style={{ fontSize: 34, opacity: 0.65 }}>Café con Juli</div>
          <div style={{ fontSize: 62, fontWeight: 800, fontFamily: DISPLAY }}>- $ 4.500</div>
        </div>
      </div>
    </Scene>
  );
}

// ── 3 · by category ────────────────────────────────────────────────────────
const SLICES = [
  ["Alquiler", 34, "#eab308"],
  ["Comida", 23, "#f97316"],
  ["Ocio", 10, "#a855f7"],
  ["Transporte", 9, "#3b82f6"],
  ["Salud", 8, "#ef4444"],
  ["Otros", 16, "#6b6780"],
] as const;

function Donut() {
  const t = useT();
  const sweep = ramp(t, 6.4, 8.2);
  const R = 270;
  const len = 2 * Math.PI * R;
  let acc = 0;
  return (
    <Scene from={6.25} to={9.15}>
      <Headline first={21} last={29} accent={[27, 29]} size={96} />
      <svg
        width="760"
        height="760"
        viewBox="-380 -380 760 760"
        style={{
          position: "absolute",
          left: 160,
          top: 545,
          transform: `rotate(${ramp(t, 6.2, 9.2, -50, 8)}deg) scale(${0.75 + 0.25 * pop(t, 6.25, 14, 90)})`,
          filter: "drop-shadow(0 30px 60px rgba(0,0,0,0.6))",
        }}
      >
        <title>Gastos por categoría</title>
        {SLICES.map(([name, pct, color]) => {
          const start = acc;
          acc += pct / 100;
          const visible = Math.max(0, Math.min(pct / 100, sweep - start));
          return (
            <circle
              key={name}
              r={R}
              fill="none"
              stroke={color}
              strokeWidth={name === "Comida" ? 130 + 24 * pop(t, 8.37) : 130}
              strokeDasharray={`${Math.max(0, visible * len - 8)} ${len}`}
              strokeDashoffset={-start * len}
              transform="rotate(-90)"
            />
          );
        })}
      </svg>
      <div
        style={{
          position: "absolute",
          top: 845,
          width: "100%",
          textAlign: "center",
          fontFamily: DISPLAY,
          transform: `scale(${pop(t, 6.7)})`,
        }}
      >
        <div style={{ fontSize: 40, color: C.dim, fontFamily: TEXT }}>Este mes</div>
        <div style={{ fontSize: 76, fontWeight: 800, color: C.text }}>{money(1340400 * sweep)}</div>
      </div>
      <div
        style={{
          position: "absolute",
          top: 1360,
          left: 90,
          right: 90,
          display: "grid",
          gridTemplateColumns: "1fr 1fr",
          gap: 22,
        }}
      >
        {SLICES.slice(0, 4).map(([name, pct, color], i) => {
          const p = pop(t, 6.9 + 0.22 * i);
          return (
            <div
              key={name}
              style={{
                transform: `scale(${p})`,
                background: C.card,
                border: `2px solid ${C.line}`,
                borderRadius: 30,
                padding: "24px 30px",
                display: "flex",
                alignItems: "center",
                gap: 20,
                fontFamily: TEXT,
              }}
            >
              <div style={{ width: 26, height: 26, borderRadius: 99, background: color }} />
              <div style={{ color: C.soft, fontSize: 36, flex: 1 }}>{name}</div>
              <div style={{ color: C.text, fontSize: 42, fontWeight: 800 }}>{pct}%</div>
            </div>
          );
        })}
      </div>
    </Scene>
  );
}

// ── 4 · the budget ─────────────────────────────────────────────────────────
function Budget() {
  const t = useT();
  const used = interpolate(t, [9.55, 11.2], [0, 1], {
    ...clamp,
    easing: Easing.inOut(Easing.quad),
  });
  const spent = 358000 * used;
  const pct = (spent / 340000) * 100;
  const over = pct > 100;
  const barColor = over ? C.red : pct > 80 ? C.peach : C.accent;
  const shake = t > 10.95 && t < 11.45 ? Math.sin(t * 80) * 28 * (11.45 - t) * 2 : 0;
  const badge = pop(t, 11.45, 9, 200);
  return (
    <Scene from={9.15} to={12.15}>
      <Headline first={30} last={38} accent={[32, 38]} size={96} />
      <div
        style={{
          position: "absolute",
          top: 660,
          left: 80,
          right: 80,
          borderRadius: 56,
          padding: 60,
          background: "rgba(23,22,32,0.94)",
          border: `3px solid ${over ? C.red : C.line}`,
          boxShadow: over ? "0 0 130px rgba(239,68,68,0.45)" : "0 50px 100px rgba(0,0,0,0.6)",
          transform: `translateX(${shake}px) scale(${0.85 + 0.15 * pop(t, 9.2)}) rotate(${ramp(t, 9.15, 10, -5, 0)}deg)`,
          fontFamily: TEXT,
        }}
      >
        <div style={{ fontSize: 56, color: C.text, fontWeight: 700 }}>Comida</div>
        <div style={{ fontSize: 34, color: C.dim, letterSpacing: "0.14em" }}>LÍMITE $ 340.000</div>
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "baseline",
            marginTop: 56,
          }}
        >
          <div
            style={{
              fontFamily: DISPLAY,
              fontSize: 124,
              fontWeight: 800,
              color: over ? C.red : C.text,
              fontVariantNumeric: "tabular-nums",
            }}
          >
            {money(spent)}
          </div>
          <div style={{ fontSize: 52, color: C.soft, fontVariantNumeric: "tabular-nums" }}>
            {Math.round(pct)}%
          </div>
        </div>
        <div
          style={{
            height: 40,
            borderRadius: 99,
            background: "rgba(255,255,255,0.08)",
            marginTop: 30,
            overflow: "hidden",
          }}
        >
          <div
            style={{
              height: "100%",
              width: `${Math.min(100, pct)}%`,
              background: barColor,
              borderRadius: 99,
            }}
          />
        </div>
      </div>
      <div
        style={{
          position: "absolute",
          top: 1240,
          width: "100%",
          display: "flex",
          justifyContent: "center",
        }}
      >
        <div
          style={{
            transform: `scale(${badge}) rotate(-4deg)`,
            background: C.red,
            color: "white",
            fontFamily: DISPLAY,
            fontWeight: 800,
            fontSize: 60,
            padding: "30px 56px",
            borderRadius: 99,
            boxShadow: "0 30px 80px rgba(239,68,68,0.5)",
          }}
        >
          Sobregirado $ 18.000
        </div>
      </div>
    </Scene>
  );
}

// ── 5 · the wallets ────────────────────────────────────────────────────────
const WALLETS = [
  ["Efectivo", "Efectivo", "$ 224.000", C.green],
  ["Banco Galicia", "Banco", "$ 6.304.200", "#f97316"],
  ["Mercado Pago", "Billetera virtual", "$ 270.100", C.blue],
  ["Dólares", "Efectivo", "US$ 2.180", "#2dd4bf"],
] as const;

function Wallets() {
  const t = useT();
  return (
    <Scene from={12.15} to={15.05}>
      <Headline first={39} last={46} accent={[43, 46]} size={92} />
      <div style={{ position: "absolute", inset: 0, perspective: 2000 }}>
        {WALLETS.map(([name, kind, amount, color], i) => {
          const p = pop(t, 12.4 + 0.36 * i, 14, 120);
          const side = i % 2 ? 1 : -1;
          const usd = name === "Dólares" ? pop(t, 14.5) : 0;
          return (
            <div
              key={name}
              style={{
                position: "absolute",
                top: 560 + i * 245,
                left: 100,
                right: 100,
                height: 215,
                borderRadius: 44,
                background: "linear-gradient(135deg, rgba(40,37,56,0.97), rgba(20,19,28,0.97))",
                border: `2px solid ${C.line}`,
                borderBottom: `8px solid ${color}`,
                boxShadow: usd
                  ? `0 0 ${110 * usd}px rgba(45,212,191,0.5)`
                  : "0 30px 60px rgba(0,0,0,0.55)",
                transform: `translateX(${side * (1 - p) * 1400}px) rotateY(${side * ((1 - p) * 55 + 4)}deg) scale(${1 + usd * 0.06})`,
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                padding: "0 50px",
                fontFamily: TEXT,
              }}
            >
              <div>
                <div style={{ fontSize: 44, color: C.text, fontWeight: 600 }}>{name}</div>
                <div style={{ fontSize: 30, color: C.dim }}>{kind}</div>
              </div>
              <div style={{ fontFamily: DISPLAY, fontSize: 70, fontWeight: 800, color }}>
                {amount}
              </div>
            </div>
          );
        })}
      </div>
    </Scene>
  );
}

// ── 6 · the close ──────────────────────────────────────────────────────────
function Close() {
  const t = useT();
  if (t < 15.0) return null;
  const orb = pop(t, 15.05, 11, 90);
  const flash = t >= 15.15 ? 1 - ramp(t, 15.15, 15.9) : 0;
  const cta = pop(t, 17.95);
  const url = pop(t, 19.3);
  const word = "LUMUS";
  return (
    <AbsoluteFill>
      <div style={{ transform: `scale(${orb})`, transformOrigin: "540px 600px" }}>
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
        {word.split("").map((letter, i) => {
          const p = pop(t, 15.18 + i * 0.07);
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
      <Headline first={48} last={52} accent={[52]} top={1140} size={82} />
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
            transform: `scale(${cta * (1 + 0.025 * Math.sin(t * 6))})`,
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
          style={{ opacity: ramp(t, 19.85, 20.2), fontFamily: TEXT, fontSize: 40, color: C.soft }}
        >
          Sin tarjeta · Cancelás cuando quieras
        </div>
        <div
          style={{
            transform: `scale(${url})`,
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

export function Aviso({ placement = "organic" }: { placement?: Placement }) {
  const t = useT();
  const brand = ramp(t, 2.4, 2.9) * (1 - ramp(t, 14.9, 15.2));
  return (
    <AbsoluteFill style={{ background: C.bg }}>
      <Background />
      <PlacementProvider value={placement}>
        <Stage part="body">
          <Hook />
          <PhoneScene />
          <Donut />
          <Budget />
          <Wallets />
        </Stage>
        <Stage part="close">
          <Close />
        </Stage>
        <Stage part="body">
          <div
            style={{
              position: "absolute",
              top: 70,
              width: "100%",
              display: "flex",
              justifyContent: "center",
              alignItems: "center",
              gap: 16,
              opacity: brand,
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
        </Stage>
      </PlacementProvider>
      <Audio src={staticFile("voice.mp3")} />
      <Audio
        src={staticFile("bed.wav")}
        volume={(f) =>
          f / FPS < 20.8 ? 0.34 : interpolate(f / FPS, [20.8, 21.4], [0.34, 0.7], clamp)
        }
      />
    </AbsoluteFill>
  );
}
