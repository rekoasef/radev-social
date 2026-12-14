import type { CSSProperties, ReactNode } from "react";
import type { Graphic } from "../script";
import { STYLE_LOOKS, type StyleLook } from "./styles";
import { cueTime, ramp, type Word } from "./timing";

// Motion graphics del formato documental: paneles oscuros sobre la imagen, con los colores del
// estilo del video (ADR 0040; Archivo: papel, tinta, ocre y rojo ladrillo). Todo entra y sale atado
// a palabras de la voz.
const FONT = "'Inter Tight Variable', sans-serif";
type PanelLook = StyleLook["panel"];
const ARCHIVO = STYLE_LOOKS.archivo.panel;
const TOP = { arriba: 560, centro: 880, abajo: 1360 } as const;
/** En 16:9 (1920×1080) los paneles son más bajos y angostos, y el contenido se achica un 20 %. */
const TOP_WIDE = { arriba: 190, centro: 330, abajo: 500 } as const;
export type GraphicFormat = "9x16" | "16x9";

const toCue = (c: Parameters<typeof cueTime>[0], words: Word[]) => cueTime(c, words);

/** 0 antes de `at`, 1 mientras está, y baja a 0 en 0,3 s después de `until`. */
function life(t: number, at: number, until: number | undefined) {
  const inn = ramp(t, at, at + 0.35);
  const out = until === undefined ? 0 : ramp(t, until, until + 0.3);
  return inn * (1 - out);
}

function Panel({
  pos,
  k,
  children,
  style,
  format = "9x16",
  look,
}: {
  pos: keyof typeof TOP;
  k: number;
  children: ReactNode;
  style?: CSSProperties;
  format?: GraphicFormat;
  look: PanelLook;
}) {
  const wide = format === "16x9";
  return (
    <div
      style={{
        position: "absolute",
        left: wide ? 110 : 70,
        ...(wide ? { width: 1000 } : { right: 70 }),
        top: wide ? TOP_WIDE[pos] : TOP[pos],
        opacity: k,
        transform: `translateY(${(1 - k) * 36}px)`,
        background: look.background,
        borderLeft: `10px solid ${look.edge}`,
        borderRadius: look.radius,
        padding: "26px 36px",
        fontFamily: FONT,
        color: look.text,
        boxShadow: "0 10px 40px rgba(0,0,0,0.5)",
        ...style,
      }}
    >
      <div style={{ zoom: wide ? 0.8 : 1 }}>{children}</div>
    </div>
  );
}

type ViewProps = {
  g: Graphic;
  t: number;
  words: Word[];
  format?: GraphicFormat;
  look?: PanelLook;
};

/**
 * One strip of a newscast's lower third, unrolled from the left as `k` goes from 0 to 1. The text
 * starts where the cards' does; the strip, at the screen's edge.
 */
function Strip({
  k,
  background,
  format,
  children,
  style,
}: {
  k: number;
  background: string;
  format: GraphicFormat;
  children: ReactNode;
  style?: CSSProperties;
}) {
  return (
    <div
      style={{
        background,
        // tighter in 16:9, so a band under another (`arriba` and `centro`) does not touch it
        padding: format === "16x9" ? "7px 100px 7px 138px" : "12px 100px 12px 70px",
        clipPath: `inset(0 ${(1 - Math.min(1, Math.max(0, k))) * 100}% 0 0)`,
        ...style,
      }}
    >
      {children}
    </div>
  );
}

/**
 * The same graphics as a newscast's lower third (`shape: "band"`). In 9:16 it crosses the whole
 * screen; in 16:9 it ends where the cards do, because the chapter card takes the right side.
 */
function BandView({ g, t, words, format = "9x16", look = ARCHIVO }: ViewProps) {
  const wide = format === "16x9";
  const end = g.until === undefined ? undefined : toCue(g.until, words);
  const at = toCue(g.kind === "cronologia" ? (g.items[0]?.at ?? 0) : g.at, words);
  const k = life(t, at, end);
  /** The second strip follows the first. */
  const k2 = (k - 0.35) / 0.65;
  const lead = { k, format, background: look.edge };
  const base = { k: k2, format, background: look.background };
  const small = { fontSize: 38, fontWeight: 600, lineHeight: 1.2 };
  const strips = () => {
    switch (g.kind) {
      case "cronologia":
        return g.items.map((it) => {
          const own = life(t, toCue(it.at, words), end);
          return (
            <Strip
              key={`${it.date}-${it.text}`}
              k={own}
              format={format}
              background={look.background}
              style={{ padding: 0, marginBottom: 6, display: "flex", alignItems: "stretch" }}
            >
              <div
                style={{
                  background: look.edge,
                  padding: `12px 28px 12px ${wide ? 138 : 70}px`,
                  minWidth: wide ? 360 : 300,
                  boxSizing: "border-box",
                  flex: "none",
                  fontSize: 46,
                  fontWeight: 900,
                }}
              >
                {it.date}
              </div>
              <div
                style={{
                  padding: "12px 60px 12px 28px",
                  alignSelf: "center",
                  fontSize: 40,
                  fontWeight: 600,
                  lineHeight: 1.15,
                }}
              >
                {it.text}
              </div>
            </Strip>
          );
        });
      case "fecha":
        return (
          <>
            <Strip {...lead}>
              <div
                style={{
                  fontSize: 78,
                  fontWeight: 900,
                  letterSpacing: "0.04em",
                  lineHeight: 1.05,
                }}
              >
                {g.text}
              </div>
            </Strip>
            {g.sub ? (
              <Strip {...base}>
                <div style={small}>{g.sub}</div>
              </Strip>
            ) : null}
          </>
        );
      case "cifra":
        return (
          <>
            <Strip {...lead}>
              <div style={{ display: "flex", alignItems: "baseline", gap: 18 }}>
                <div
                  style={{
                    fontSize: 140,
                    fontWeight: 900,
                    lineHeight: 1,
                    fontVariantNumeric: "tabular-nums",
                  }}
                >
                  {Math.round(g.value * ramp(t, at, at + 1.3)).toLocaleString("es-AR")}
                </div>
                {g.unit ? <div style={{ fontSize: 58, fontWeight: 800 }}>{g.unit}</div> : null}
              </div>
            </Strip>
            <Strip {...base}>
              <div style={small}>{g.label}</div>
            </Strip>
          </>
        );
      case "nombre":
        return (
          <>
            <Strip {...lead}>
              <div style={{ fontSize: 58, fontWeight: 900, lineHeight: 1.05 }}>{g.name}</div>
            </Strip>
            <Strip {...base}>
              <div style={small}>{g.role}</div>
            </Strip>
          </>
        );
      default:
        return (
          <>
            <Strip {...lead} background={look.background} style={{ paddingTop: 24 }}>
              <div style={{ fontSize: 48, fontWeight: 700, fontStyle: "italic", lineHeight: 1.2 }}>
                “{g.text}”
              </div>
            </Strip>
            <Strip {...base} background={look.edge}>
              <div style={{ ...small, fontWeight: 700 }}>{g.by}</div>
            </Strip>
          </>
        );
    }
  };
  return (
    <div
      style={{
        position: "absolute",
        left: 0,
        top: wide ? TOP_WIDE[g.pos] : TOP[g.pos],
        ...(g.kind === "nombre"
          ? { width: "max-content", maxWidth: wide ? 1110 : 930 }
          : wide
            ? { width: 1110 }
            : { right: 0 }),
        fontFamily: FONT,
        color: look.text,
      }}
    >
      <div style={{ zoom: wide ? 0.8 : 1 }}>{strips()}</div>
    </div>
  );
}

export function GraphicView(props: ViewProps) {
  return props.look?.shape === "band" ? <BandView {...props} /> : <CardView {...props} />;
}

function CardView({ g, t, words, format = "9x16", look = ARCHIVO }: ViewProps) {
  if (g.kind === "cronologia") {
    const times = g.items.map((it) => toCue(it.at, words));
    const end = g.until === undefined ? undefined : toCue(g.until, words);
    const k = life(t, times[0] ?? 0, end);
    return (
      <Panel pos={g.pos} k={k} format={format} look={look}>
        {g.items.map((it, i) => {
          const a = ramp(t, times[i] ?? 0, (times[i] ?? 0) + 0.35);
          return (
            <div
              key={`${it.date}-${it.text}`}
              style={{
                display: "flex",
                alignItems: "center",
                gap: 22,
                padding: "10px 0",
                opacity: a,
                transform: `translateX(${(1 - a) * -30}px)`,
              }}
            >
              <div
                style={{
                  width: 22,
                  height: 22,
                  borderRadius: 11,
                  background: look.mark,
                  flex: "none",
                }}
              />
              <div style={{ fontSize: 46, fontWeight: 900, color: look.accent, minWidth: 190 }}>
                {it.date}
              </div>
              <div style={{ fontSize: 40, fontWeight: 600 }}>{it.text}</div>
            </div>
          );
        })}
      </Panel>
    );
  }
  const at = toCue(g.at, words);
  const k = life(t, at, g.until === undefined ? undefined : toCue(g.until, words));
  if (g.kind === "fecha") {
    return (
      <Panel pos={g.pos} k={k} format={format} look={look}>
        <div style={{ fontSize: 78, fontWeight: 900, letterSpacing: "0.04em", lineHeight: 1.05 }}>
          {g.text}
        </div>
        {g.sub ? (
          <div style={{ fontSize: 38, fontWeight: 600, color: look.accent, marginTop: 8 }}>
            {g.sub}
          </div>
        ) : null}
      </Panel>
    );
  }
  if (g.kind === "cifra") {
    const n = Math.round(g.value * ramp(t, at, at + 1.3));
    return (
      <Panel pos={g.pos} k={k} format={format} look={look}>
        <div style={{ display: "flex", alignItems: "baseline", gap: 18 }}>
          <div
            style={{
              fontSize: 150,
              fontWeight: 900,
              color: look.accent,
              lineHeight: 1,
              fontVariantNumeric: "tabular-nums",
            }}
          >
            {n.toLocaleString("es-AR")}
          </div>
          {g.unit ? <div style={{ fontSize: 58, fontWeight: 800 }}>{g.unit}</div> : null}
        </div>
        <div style={{ fontSize: 38, fontWeight: 600, marginTop: 6, opacity: 0.9 }}>{g.label}</div>
      </Panel>
    );
  }
  if (g.kind === "nombre") {
    return (
      <Panel
        pos={g.pos}
        k={k}
        format={format}
        look={look}
        style={{ right: "auto", maxWidth: 860, ...(format === "16x9" ? { width: "auto" } : {}) }}
      >
        <div style={{ fontSize: 58, fontWeight: 900, lineHeight: 1.05 }}>{g.name}</div>
        <div style={{ fontSize: 34, fontWeight: 600, color: look.accent, marginTop: 6 }}>
          {g.role}
        </div>
      </Panel>
    );
  }
  return (
    <Panel pos={g.pos} k={k} format={format} look={look}>
      <div
        style={{ fontSize: 120, fontWeight: 900, color: look.mark, lineHeight: 0.6, height: 50 }}
      >
        “
      </div>
      <div style={{ fontSize: 48, fontWeight: 700, fontStyle: "italic", lineHeight: 1.2 }}>
        {g.text}
      </div>
      <div style={{ fontSize: 32, fontWeight: 600, color: look.accent, marginTop: 12 }}>
        — {g.by}
      </div>
    </Panel>
  );
}
