// La tarjeta de presupuesto de Lumus, importada de su código: acá solo se la mueve y se le pasan datos.

import type { CSSProperties, ReactNode } from "react";
import {
  AbsoluteFill,
  continueRender,
  delayRender,
  Easing,
  interpolate,
  staticFile,
} from "remotion";
import { BudgetCard } from "@/components/modules/finanzas/budget-card";
import { Background, C, clamp, DISPLAY, pop, ramp, useT } from "../kit";
import data from "./budget.generated.json";
import "./lumus.generated.css";

// Las mismas tres tipografías que carga Lumus con next/font.
const fonts = delayRender("lumus fonts");
Promise.all(
  (
    [
      ["LumusGeist", "geist.woff2"],
      ["LumusGeistMono", "geist-mono.woff2"],
      ["LumusHanken", "hanken.woff2"],
    ] as const
  ).map(async ([family, file]) => {
    const face = new FontFace(family, `url(${staticFile(file)})`, { weight: "100 900" });
    await face.load();
    document.fonts.add(face);
  }),
).then(() => continueRender(fonts));

/** Las variables que pone next/font, y sin transiciones CSS: el video se dibuja cuadro por cuadro. */
function LumusSurface({ children, style }: { children: ReactNode; style?: CSSProperties }) {
  return (
    <div
      className="lumus-surface"
      style={
        {
          "--font-geist-sans": "LumusGeist",
          "--font-geist-mono": "LumusGeistMono",
          "--font-hanken": "LumusHanken",
          fontFamily: "LumusGeist, sans-serif",
          color: "var(--text-primary)",
          lineHeight: 1.5,
          WebkitFontSmoothing: "antialiased",
          ...style,
        } as CSSProperties
      }
    >
      <style>{".lumus-surface *{transition:none!important;animation:none!important}"}</style>
      {children}
    </div>
  );
}

const noop = () => {};
type Budget = Parameters<typeof BudgetCard>[0]["budget"];
const budget = data.budget as unknown as Budget;

function Card({ value }: { value: Budget }) {
  return (
    <BudgetCard
      budget={value}
      month={data.month}
      year={data.year}
      today={data.today}
      onEdit={noop}
      onDelete={noop}
    />
  );
}

/** Los mismos datos que la app, para compararla con su captura. */
export function Compare() {
  return (
    <LumusSurface style={{ position: "absolute", inset: 0, background: "var(--bg-base)" }}>
      <div style={{ width: data.width }}>
        <Card value={budget} />
      </div>
    </LumusSurface>
  );
}

// ── el clip ────────────────────────────────────────────────────────────────
const all = [...(data.budget.expenses?.items ?? [])].reverse(); // del más viejo al más nuevo
const base = data.budget.spent - all.reduce((sum, e) => sum + e.amountARS, 0);
const FIRST = 0.9;
const STEP = 5.2 / Math.max(1, all.length);

/** Cuánto va gastado y qué gastos hay a los `t` segundos: cada uno entra con su monto real. */
function stateAt(t: number): Budget {
  let spent = base;
  let shown = 0;
  all.forEach((e, i) => {
    const at = FIRST + i * STEP;
    if (t < at) return;
    shown = i + 1;
    spent += e.amountARS * interpolate(t, [at, at + STEP * 0.8], [0, 1], clamp);
  });
  const items = all.slice(0, shown).reverse();
  const older = (data.budget.expenses?.count ?? all.length) - all.length;
  return {
    ...budget,
    spent: Math.round(spent),
    expenses: { items, count: shown ? shown + older : 0 },
  } as Budget;
}

export const CLIP_SECONDS = 8;

export function Clip() {
  const t = useT();
  const value = stateAt(t);
  const over = (value.spent ?? 0) > value.amount;
  const crossed = over ? 1 : 0;
  const enter = pop(t, 0.1, 15, 100);
  // `zoom` dibuja la interfaz ya grande (nítida); `scale` solo hace el movimiento de cámara.
  const zoom = 940 / data.width;
  const scale = (0.94 + 0.06 * enter) * (1 + 0.05 * ramp(t, 1, 7.5));
  const tilt = ramp(t, 0.1, 2.2, 22, 5) + Math.sin(t * 0.9) * 2;
  const shake = over && t < 6.5 ? Math.sin(t * 70) * 10 * Math.max(0, 6.5 - t) : 0;
  const title = ramp(t, 0.2, 0.9);

  return (
    <AbsoluteFill style={{ background: C.bg }}>
      <Background alert={crossed * ramp(t, 5.6, 6.1)} />
      <div
        style={{
          position: "absolute",
          top: 190,
          left: 70,
          right: 70,
          textAlign: "center",
          fontFamily: DISPLAY,
          fontWeight: 800,
          fontSize: 86,
          lineHeight: 1.08,
          letterSpacing: "-0.025em",
          color: C.text,
          opacity: title,
          transform: `translateY(${(1 - title) * 50}px)`,
        }}
      >
        Cada gasto que anotás, <span style={{ color: C.accent }}>se descuenta solo.</span>
      </div>
      <AbsoluteFill
        style={{
          top: 200,
          justifyContent: "center",
          alignItems: "center",
          perspective: 2400,
          opacity: interpolate(t, [0.1, 0.6], [0, 1], {
            ...clamp,
            easing: Easing.out(Easing.quad),
          }),
        }}
      >
        <div
          style={{
            width: data.width * zoom,
            transform: `translate(${shake}px, ${(1 - enter) * 500}px) scale(${scale}) rotateY(${tilt}deg) rotateX(${tilt * 0.5}deg)`,
          }}
        >
          <LumusSurface style={{ zoom, width: data.width }}>
            <Card value={value} />
          </LumusSurface>
        </div>
      </AbsoluteFill>
    </AbsoluteFill>
  );
}
