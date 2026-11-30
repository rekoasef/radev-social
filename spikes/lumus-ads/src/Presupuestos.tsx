import { AbsoluteFill, Audio, Easing, Img, interpolate, staticFile } from "remotion";
import {
  Background,
  BrandBar,
  C,
  Close,
  clamp,
  DISPLAY,
  FPS,
  Headline,
  money,
  Phone,
  pop,
  ramp,
  SCREEN_H,
  SCREEN_W,
  Scene,
  Tap,
  TEXT,
  useT,
  type Word,
} from "./kit";
import { type Placement, PlacementProvider, Stage } from "./placement";
import voice from "./voice-presupuestos.json";

export const DURATION = Math.round(24.2 * FPS);
const S = voice.scenes as Word[][];
const LIMIT = 340000;

// ── 1 · the month is longer than the salary ────────────────────────────────
function Hook() {
  const t = useT();
  const day = interpolate(t, [0.15, 1.7], [0, 18], clamp);
  const money_ = 1 - day / 18;
  return (
    <Scene from={0} to={2.2}>
      <Headline words={S[0] as Word[]} accent={["sueldo", "mes"]} top={220} size={112} />
      <div style={{ position: "absolute", top: 640, left: 100, right: 100, fontFamily: TEXT }}>
        <div style={{ fontSize: 36, letterSpacing: "0.2em", color: C.dim }}>TU SUELDO</div>
        <div
          style={{
            height: 54,
            borderRadius: 99,
            background: "rgba(255,255,255,0.08)",
            marginTop: 18,
            overflow: "hidden",
          }}
        >
          <div
            style={{
              height: "100%",
              width: `${money_ * 100}%`,
              borderRadius: 99,
              background: money_ < 0.25 ? C.red : C.accent,
            }}
          />
        </div>
        <div
          style={{ display: "grid", gridTemplateColumns: "repeat(6, 1fr)", gap: 18, marginTop: 60 }}
        >
          {Array.from({ length: 30 }, (_, i) => {
            const gone = i < day;
            const left = t > 1.7 && i >= 18;
            const p = left ? pop(t, 1.7 + (i - 18) * 0.025) : 0;
            return (
              <div
                // biome-ignore lint: fixed calendar
                key={i}
                style={{
                  height: 112,
                  borderRadius: 24,
                  display: "grid",
                  placeItems: "center",
                  fontSize: 40,
                  fontWeight: 700,
                  background: left
                    ? `rgba(239,68,68,${0.28 * p})`
                    : gone
                      ? "rgba(189,180,255,0.20)"
                      : C.card,
                  border: `2px solid ${left ? C.red : C.line}`,
                  color: left ? C.red : gone ? C.accent : C.dim,
                  transform: `scale(${left ? 1 + 0.08 * (1 - Math.min(1, p)) : 1})`,
                }}
              >
                {i + 1}
              </div>
            );
          })}
        </div>
      </div>
    </Scene>
  );
}

// ── 2 · set a limit, in the real app ───────────────────────────────────────
function Form() {
  const t = useT();
  const sheet = ramp(t, 3.1, 3.55);
  const screen =
    t < 4.25
      ? "p-form0"
      : t < 4.8
        ? "p-form1"
        : t < 5.0
          ? "p-form2"
          : t < 5.15
            ? "p-form3"
            : "p-form4";
  return (
    <Scene from={2.2} to={5.4}>
      <Headline words={S[1] as Word[]} accent={["tope", "comida"]} size={82} top={170} />
      <Phone
        top={610}
        transform={`translateY(${(1 - pop(t, 2.2, 16, 90)) * 1300}px) rotateY(${ramp(t, 2.2, 3.4, 30, 7) + Math.sin(t * 1.3) * 3}deg) rotateX(${ramp(t, 2.2, 3.4, 16, 3)}deg) scale(${1 + 0.07 * ramp(t, 3.6, 4.3)})`}
      >
        <Img
          src={staticFile("p-lista.png")}
          style={{ width: SCREEN_W, position: "absolute", top: 0 }}
        />
        <AbsoluteFill style={{ background: "black", opacity: sheet * 0.55 }} />
        <Img
          src={staticFile(`${screen}.png`)}
          style={{
            width: SCREEN_W,
            position: "absolute",
            top: (1 - sheet) * SCREEN_H,
            opacity: sheet > 0 ? 1 : 0,
          }}
        />
        <Tap x={103} y={178} at={3.05} />
      </Phone>
    </Scene>
  );
}

// ── 3, 4, 5 · one card that fills up ───────────────────────────────────────
const EXPENSES = [
  ["Supermercado", 58000, 5.9],
  ["Almuerzo", 37000, 6.45],
  ["Café", 33000, 7.0],
] as const;

const ROWS = [
  ["30/11", "Café con Juli", "$ 4.500"],
  ["25/11", "Supermercado Coto", "$ 58.000"],
  ["25/11", "Café", "$ 33.000"],
  ["21/11", "Almuerzo trabajo", "$ 37.000"],
] as const;

function spentAt(t: number): number {
  if (t < 8.3)
    return EXPENSES.reduce((sum, [, amount, at]) => sum + amount * ramp(t, at + 0.2, at + 0.5), 0);
  const ease = { ...clamp, easing: Easing.inOut(Easing.quad) };
  if (t < 11.4) return interpolate(t, [8.4, 9.5], [128000, 0.8 * LIMIT], ease);
  return interpolate(t, [11.5, 12.8], [0.8 * LIMIT, 358000], ease);
}

function Card() {
  const t = useT();
  if (t < 5.35 || t > 14.9) return null;
  const spent = spentAt(t);
  const pct = (spent / LIMIT) * 100;
  const over = spent > LIMIT;
  const near = !over && Math.round(pct) >= 80;
  const color = over ? C.red : near ? C.peach : C.accent;
  const shake = t > 12.75 && t < 13.25 ? Math.sin(t * 80) * 28 * (13.25 - t) * 2 : 0;
  const lift = ramp(t, 13.2, 13.7);
  const inn = pop(t, 5.4, 15, 110);
  const out = ramp(t, 14.5, 14.8);
  return (
    <div
      style={{
        position: "absolute",
        top: 720 - lift * 140,
        left: 80,
        right: 80,
        borderRadius: 56,
        padding: "52px 60px",
        background: "rgba(23,22,32,0.95)",
        border: `3px solid ${over || near ? color : C.line}`,
        boxShadow: over
          ? "0 0 130px rgba(239,68,68,0.45)"
          : near
            ? "0 0 100px rgba(255,184,110,0.35)"
            : "0 50px 100px rgba(0,0,0,0.6)",
        transform: `translateX(${shake}px) translateY(${-out * 200}px) scale(${0.8 + 0.2 * inn})`,
        opacity: Math.min(1, inn) * (1 - out),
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
          marginTop: 44,
        }}
      >
        <div
          style={{
            fontFamily: DISPLAY,
            fontSize: 124,
            fontWeight: 800,
            color: over || near ? color : C.text,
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
          position: "relative",
          height: 40,
          borderRadius: 99,
          background: "rgba(255,255,255,0.08)",
          marginTop: 24,
        }}
      >
        <div
          style={{
            height: "100%",
            width: `${Math.min(100, pct)}%`,
            background: color,
            borderRadius: 99,
          }}
        />
        <div
          style={{
            position: "absolute",
            left: "80%",
            top: -14,
            bottom: -14,
            width: 5,
            background: C.peach,
            opacity: ramp(t, 8.1, 8.5) * (over ? 0 : 1),
          }}
        />
      </div>
      <div style={{ fontSize: 40, color: over ? C.red : C.soft, marginTop: 30 }}>
        {over ? `Sobregirado ${money(spent - LIMIT)}` : `Te queda ${money(LIMIT - spent)}`}
      </div>
      <div style={{ overflow: "hidden", height: lift * 380 }}>
        <div style={{ borderTop: `2px solid ${C.line}`, marginTop: 30, paddingTop: 12 }}>
          {ROWS.map(([date, name, amount], i) => {
            const p = pop(t, 13.5 + i * 0.2);
            return (
              <div
                key={name}
                style={{
                  display: "flex",
                  gap: 28,
                  padding: "19px 0",
                  fontSize: 38,
                  opacity: Math.min(1, p),
                  transform: `translateX(${(1 - p) * 120}px)`,
                }}
              >
                <span style={{ color: C.dim }}>{date}</span>
                <span style={{ color: C.soft, flex: 1 }}>{name}</span>
                <span style={{ color: C.text, fontWeight: 700 }}>{amount}</span>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

function Filling() {
  const t = useT();
  return (
    <>
      <Scene from={5.4} to={8.0}>
        <Headline words={S[2] as Word[]} accent={["descuenta", "solo"]} />
      </Scene>
      <Scene from={8.0} to={11.05}>
        <Headline words={S[3] as Word[]} accent={["ochenta", "avisa"]} size={86} />
      </Scene>
      <Scene from={11.05} to={14.6}>
        <Headline words={S[4] as Word[]} accent={["rojo"]} size={86} />
      </Scene>
      <Card />
      {/* each expense flies into the card */}
      {EXPENSES.map(([name, amount, at], i) => {
        if (t < at - 0.1 || t > at + 0.55) return null;
        const go = ramp(t, at + 0.2, at + 0.55);
        return (
          <div
            key={name}
            style={{
              position: "absolute",
              left: 180 + i * 90,
              top: 1360 - go * 420,
              transform: `scale(${pop(t, at - 0.1) * (1 - go * 0.65)}) rotate(${(i - 1) * 4}deg)`,
              opacity: 1 - go * go,
              background: C.text,
              color: C.bg,
              borderRadius: 36,
              padding: "28px 44px",
              fontFamily: TEXT,
              boxShadow: "0 30px 70px rgba(0,0,0,0.6)",
            }}
          >
            <div style={{ fontSize: 34, opacity: 0.65 }}>{name}</div>
            <div style={{ fontSize: 58, fontWeight: 800, fontFamily: DISPLAY }}>
              - {money(amount)}
            </div>
          </div>
        );
      })}
      <Alert />
    </>
  );
}

/** The app's own notice, with its wording. */
function Alert() {
  const t = useT();
  if (t < 9.5 || t > 12.4) return null;
  const p = pop(t, 9.55, 14, 140);
  const out = ramp(t, 12.05, 12.35);
  return (
    <div
      style={{
        position: "absolute",
        left: 60,
        right: 60,
        top: 1290,
        transform: `translateY(${(1 - p) * 500 + out * 300}px)`,
        opacity: 1 - out,
        background: C.text,
        borderRadius: 48,
        padding: "34px 40px",
        display: "flex",
        gap: 30,
        alignItems: "center",
        fontFamily: TEXT,
        boxShadow: "0 40px 100px rgba(0,0,0,0.7)",
      }}
    >
      <Img
        src={staticFile("lumus-orb.png")}
        style={{ width: 120, height: 120, borderRadius: 28, background: C.bg }}
      />
      <div style={{ color: C.bg }}>
        <div style={{ fontSize: 40, fontWeight: 800 }}>Presupuesto de Comida al 80%</div>
        <div style={{ fontSize: 33, opacity: 0.7, marginTop: 8 }}>
          $ 272.000 de $ 340.000 · te quedan $ 68.000
        </div>
      </div>
    </div>
  );
}

// ── 6 · next month ─────────────────────────────────────────────────────────
const LIMITS = [
  ["Comida", "$ 340.000", "#f97316"],
  ["Ocio", "$ 60.000", "#a855f7"],
] as const;

function NextMonth() {
  const t = useT();
  const flip = ramp(t, 15.0, 15.5);
  return (
    <Scene from={14.6} to={17.2}>
      <Headline words={S[5] as Word[]} accent={["topes"]} />
      <div
        style={{
          position: "absolute",
          top: 600,
          left: 0,
          right: 0,
          display: "flex",
          justifyContent: "center",
          perspective: 1200,
        }}
      >
        <div
          style={{
            transform: `rotateX(${flip < 0.5 ? flip * 180 : (flip - 1) * 180}deg)`,
            fontFamily: DISPLAY,
            fontWeight: 800,
            fontSize: 78,
            color: C.bg,
            background: C.accent,
            borderRadius: 36,
            padding: "26px 70px",
            width: 700,
            textAlign: "center",
          }}
        >
          {flip < 0.5 ? "Noviembre" : "Diciembre"}
        </div>
      </div>
      {LIMITS.map(([name, limit, color], i) => {
        const p = pop(t, 15.5 + i * 0.25, 14, 120);
        return (
          <div
            key={name}
            style={{
              position: "absolute",
              top: 860 + i * 300,
              left: 80,
              right: 80,
              borderRadius: 48,
              padding: "44px 56px",
              background: "rgba(23,22,32,0.95)",
              border: `2px solid ${C.line}`,
              transform: `translateX(${(1 - p) * (i % 2 ? 1400 : -1400)}px)`,
              fontFamily: TEXT,
            }}
          >
            <div
              style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline" }}
            >
              <div style={{ fontSize: 54, fontWeight: 700, color: C.text }}>{name}</div>
              <div style={{ fontSize: 40, color: C.soft }}>$ 0 de {limit}</div>
            </div>
            <div
              style={{
                height: 34,
                borderRadius: 99,
                background: "rgba(255,255,255,0.08)",
                marginTop: 34,
              }}
            >
              <div style={{ width: 34, height: 34, borderRadius: 99, background: color }} />
            </div>
          </div>
        );
      })}
    </Scene>
  );
}

export function Presupuestos({ placement = "organic" }: { placement?: Placement }) {
  const t = useT();
  const alert = ramp(t, 12.75, 13.0) * (1 - ramp(t, 14.4, 14.9));
  const close = S[6] as Word[];
  return (
    <AbsoluteFill style={{ background: C.bg }}>
      <Background alert={alert} />
      <PlacementProvider value={placement}>
        <Stage part="body">
          <Hook />
          <Form />
          <Filling />
          <NextMonth />
        </Stage>
        <Stage part="close">
          <Close
            at={17.25}
            words={close.slice(
              1,
              close.findIndex((w) => w.word === "Probalo"),
            )}
            cta={20.18}
          />
        </Stage>
        <Stage part="body">
          <BrandBar from={2.3} to={17.2} />
        </Stage>
      </PlacementProvider>
      <Audio src={staticFile("voice-presupuestos.mp3")} />
      <Audio
        src={staticFile("bed-presupuestos.wav")}
        volume={(f) => interpolate(f / FPS, [22.6, 23.1], [0.34, 0.7], clamp)}
      />
    </AbsoluteFill>
  );
}
