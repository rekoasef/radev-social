import "@fontsource-variable/inter-tight";
import { STYLE_LOOKS, type StyleLook } from "./styles";
import type { Word } from "./timing";

// Subtítulos karaoke: lo dicho en blanco, lo que falta en gris (o, palabra por palabra, sin verse
// todavía; ADR 0040), 1–2 palabras clave en caja. Colores y forma según el estilo.
const FONT = "'Inter Tight Variable', sans-serif";
const norm = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9%]/g, "");

const MAX_WORDS = 5;
function toLines(words: Word[]) {
  const lines: Word[][] = [];
  let cur: Word[] = [];
  for (const w of words) {
    cur.push(w);
    if (cur.length >= MAX_WORDS || /[.,:;?!]$/.test(w.word)) {
      lines.push(cur);
      cur = [];
    }
  }
  if (cur.length) lines.push(cur);
  return lines;
}

/** How long a word takes to pop in, in `pop` mode (seconds). */
const POP = 0.12;

export function Karaoke({
  words,
  highlight,
  t,
  top = 286,
  maxWidth = 940,
  fontSize = 60,
  look = STYLE_LOOKS.archivo.captions,
}: {
  words: Word[];
  highlight: string[];
  t: number;
  top?: number;
  maxWidth?: number;
  fontSize?: number;
  look?: StyleLook["captions"];
}) {
  const keys = new Set(highlight.map(norm));
  const lines = toLines(words);
  const line = [...lines].reverse().find((l) => (l[0]?.start ?? 0) <= t) ?? lines[0] ?? [];
  const pop = look.mode === "pop";
  return (
    <div
      style={{
        position: "absolute",
        top,
        left: "50%",
        transform: "translateX(-50%)",
        width: "max-content",
        maxWidth,
        display: "flex",
        flexWrap: "wrap",
        // `pop` fills from the left, like a newscast's lower third being typed: each word brings its
        // piece of the strip, and the words still to come keep their place (nothing jumps).
        justifyContent: pop ? "flex-start" : "center",
        gap: pop ? "8px 0" : "6px 14px",
        // V0-10: franja oscura detrás, del ancho del texto. Sin ella, el segundo renglón se perdía
        // contra el escenario (estantes, el plano).
        background: pop ? "transparent" : look.strip,
        borderRadius: look.radius,
        padding: pop ? 0 : "14px 22px",
        fontFamily: FONT,
        fontSize: Math.round(fontSize * look.scale),
        fontWeight: 800,
        lineHeight: 1.15,
        textTransform: look.uppercase ? "uppercase" : undefined,
        textShadow: "0 4px 14px rgba(0,0,0,0.6)",
      }}
    >
      {line.map((w) => {
        const said = t >= w.start;
        const key = said && keys.has(norm(w.word));
        // `pop`: a word not said yet keeps its place (the strip does not jump) but is not seen.
        const k = pop ? Math.min(1, Math.max(0, (t - w.start) / POP)) : 1;
        return (
          <span
            key={w.start}
            style={{
              color: said ? "#FFFFFF" : look.unsaid,
              background: key ? look.key.background : pop ? look.strip : "transparent",
              border: key ? `3px solid ${look.key.border}` : "3px solid transparent",
              borderRadius: pop ? 0 : Math.min(10, look.radius),
              padding: pop ? "6px 14px" : "0 10px",
              ...(pop
                ? { opacity: k, transform: `scale(${0.9 + 0.1 * k})`, display: "inline-block" }
                : {}),
            }}
          >
            {w.word.replace(/\.{3}/g, "…")}
          </span>
        );
      })}
    </div>
  );
}
