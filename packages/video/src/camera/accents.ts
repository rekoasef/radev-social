// The strong effects of the energetic style (ADR 0049), worked out by code from the cut: a punch on
// a strong word, a shake when a big word lands, a sweep between two pieces of the talk and a warm
// light coming back from a take. Never too many: if everything moves, nothing stands out. No I/O.
import { EDIT_FPS } from "../edits/framing";

export type CameraAccentKind = "punch" | "shake" | "sweep" | "leak";
/** `at`: the frame of the video where it hits; `side`: where a sweep goes. */
export type CameraAccent = { kind: CameraAccentKind; at: number; side: -1 | 1 };

type Span = { from: number; frames: number };

/** The least time between two of them. */
export const ACCENT_GAP = 2 * EDIT_FPS;
/** And between two of the same kind: the same trick over and over tires. */
export const SAME_GAP: Record<CameraAccentKind, number> = {
  punch: 3 * EDIT_FPS,
  shake: ACCENT_GAP,
  sweep: 6 * EDIT_FPS,
  leak: 5 * EDIT_FPS,
};
/** How long each one takes, in frames, before and after it hits. */
export const ACCENT_FRAMES: Record<CameraAccentKind, { before: number; after: number }> = {
  punch: { before: 0, after: 12 },
  shake: { before: 0, after: 10 },
  sweep: { before: 4, after: 6 },
  leak: { before: 4, after: 12 },
};

/** The rarer it is in a cut, the sooner it gets its place. */
const ORDER: CameraAccentKind[] = ["shake", "leak", "punch", "sweep"];

export function cameraAccents(input: {
  pieces: readonly Span[];
  covers: readonly (Span & { split: boolean })[];
  /** The big words behind the person: nothing sweeps the person away from them. */
  big: readonly Span[];
  /** The frames where the camera moves in on a strong word. */
  strong: readonly number[];
  /** Where the talk ends: nothing hits on the end card. */
  talk: number;
}): CameraAccent[] {
  const within = (spans: readonly Span[], from: number, to: number) =>
    spans.some((s) => from < s.from + s.frames && to > s.from);
  const free = (kind: CameraAccentKind, at: number, spans: readonly Span[]) => {
    const { before, after } = ACCENT_FRAMES[kind];
    return at - before >= 0 && at + after <= input.talk && !within(spans, at - before, at + after);
  };
  const { covers, big } = input;
  const at: Record<CameraAccentKind, number[]> = {
    shake: big.map((b) => b.from).filter((f) => f + ACCENT_FRAMES.shake.after <= input.talk),
    // Back to the person, and not to another take right after.
    leak: covers
      .filter((c) => !c.split)
      .map((c) => c.from + c.frames)
      .filter(
        (f) =>
          f + ACCENT_FRAMES.leak.after <= input.talk &&
          !within(covers, f, f + EDIT_FPS) &&
          !within(big, f, f + ACCENT_FRAMES.leak.after),
      ),
    punch: input.strong.filter((f) => free("punch", f, [...covers, ...big])),
    sweep: input.pieces
      .slice(1)
      .flatMap((p) => (free("sweep", p.from, [...covers, ...big]) ? [p.from] : [])),
  };
  const placed: CameraAccent[] = [];
  for (const kind of ORDER) {
    for (const frame of [...at[kind]].sort((a, b) => a - b)) {
      const near = placed.some(
        (p) => Math.abs(p.at - frame) < (p.kind === kind ? SAME_GAP[kind] : ACCENT_GAP),
      );
      if (near) continue;
      placed.push({ kind, at: frame, side: 1 });
    }
  }
  placed.sort((a, b) => a.at - b.at);
  // Each sweep goes to the other side than the one before.
  let side: -1 | 1 = 1;
  return placed.map((accent) => {
    if (accent.kind !== "sweep") return accent;
    side = side === 1 ? -1 : 1;
    return { ...accent, side };
  });
}

/** What the accents do to the person's picture on a frame. */
export type AccentMove = {
  /** Added to how close the camera is. */
  zoom: number;
  /** The whole picture, in parts of its size; `scale` hides its edges, and the blur's dark ones. */
  x: number;
  y: number;
  scale: number;
  /** How much it is blurred sideways, from 0 to 1. */
  blur: number;
};

const STILL: AccentMove = { zoom: 0, x: 0, y: 0, scale: 1, blur: 0 };
const PUNCH = 0.16;
const SHAKE = 0.016;
const SWEEP = 0.15;
/** How wide the sweep blurs, in parts of the width (the deviation of the blur). */
export const SWEEP_BLUR = 0.035;

export function accentMove(accents: readonly CameraAccent[], frame: number): AccentMove {
  const accent = accents.find((a) => {
    const { before, after } = ACCENT_FRAMES[a.kind];
    return frame >= a.at - before && frame < a.at + after;
  });
  if (!accent) return STILL;
  const { before, after } = ACCENT_FRAMES[accent.kind];
  const since = frame - accent.at;
  const left = 1 - Math.max(0, since) / after;
  switch (accent.kind) {
    case "punch":
      // In at once, and back slowly.
      return { ...STILL, zoom: PUNCH * left ** 2 };
    case "shake": {
      const much = SHAKE * left;
      const x = much * Math.cos(since * 2.4);
      const y = much * Math.sin(since * 3.1 + 1) * 0.6;
      return { ...STILL, x, y, scale: 1 + 2 * much };
    }
    case "sweep": {
      // Out to one side faster and faster; in from the other, slower and slower.
      const away = since < 0 ? ((since + before + 1) / (before + 1)) ** 2 : left ** 3;
      const x = (since < 0 ? 1 : -1) * accent.side * SWEEP * away;
      return { ...STILL, x, scale: 1 + 2 * (Math.abs(x) + 2 * SWEEP_BLUR * away), blur: away };
    }
    case "leak":
      return STILL;
  }
}

/** The warm light on a frame: how strong (0 to 1) and where it is across; null: none. */
export function leakAt(
  accents: readonly CameraAccent[],
  frame: number,
): { strength: number; x: number } | null {
  const { before, after } = ACCENT_FRAMES.leak;
  const leak = accents.find(
    (a) => a.kind === "leak" && frame >= a.at - before && frame < a.at + after,
  );
  if (!leak) return null;
  const since = frame - leak.at;
  const strength = since < 0 ? (since + before + 1) / (before + 1) : (1 - since / after) ** 1.5;
  return { strength, x: (since + before) / (before + after) };
}
