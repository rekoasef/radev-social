// What is dragged on the timeline of an on-camera video (ADR 0053, step 4). Everything in a cut is
// tied to a word, so whatever is dropped lands on the nearest one: take out a phrase later and the
// rest stays in its place. No I/O.
import { EDIT_FPS } from "../edits/framing";
import type { Transcript } from "../transcript";
import { type CutPiece, cutPieces, wordFrame } from "./cut";
import { type CameraHandResult, setWordsKept } from "./edit";
import { isTransition } from "./effects";
import { rewordGraphic } from "./graphics";
import { type PanelScene, rewordScene } from "./panel";
import { type CameraPlanDoc, checkCameraEffects, keptWord } from "./plan";

/** Something on a word of the timeline; the text at the start is always on the first one. */
export type TimelineItem =
  | {
      kind: "sign" | "big" | "label" | "graphic" | "camera" | "effect" | "scene" | "demo";
      at: number;
    }
  | { kind: "hook" };

type Clips = Parameters<typeof checkCameraEffects>[2];

/** The words of the video, in order. */
const wordsOf = (plan: Pick<CameraPlanDoc, "pieces">, transcript: Transcript): number[] =>
  transcript.phrases.flatMap((p) => p.words.map((w) => w.id)).filter((id) => keptWord(plan, id));

const LISTS = {
  sign: "signs",
  big: "big",
  label: "labels",
  graphic: "graphics",
  camera: "camera",
  effect: "effects",
  demo: "demos",
} as const;

const listOf = (
  plan: CameraPlanDoc,
  kind: keyof typeof LISTS | "scene",
): readonly { at: number }[] => (kind === "scene" ? plan.panel?.scenes : plan[LISTS[kind]]) ?? [];

/** Scenes and demos never step on another one of theirs. */
function clash(
  list: readonly { at: number; until: number }[],
  but: number,
  at: number,
  until: number,
) {
  return list.some((i) => i.at !== but && at <= i.until && until >= i.at);
}

/** The word whose start (or end) is closest to a frame, among `ids`; null if there are none. */
export function nearestWord(
  transcript: Transcript,
  pieces: readonly CutPiece[],
  ids: readonly number[],
  frame: number,
  edge: "start" | "end",
): number | null {
  let best: { id: number; far: number } | null = null;
  for (const id of ids) {
    const at = wordFrame(transcript, pieces, id, edge);
    if (at === null) continue;
    const far = Math.abs(at - frame);
    if (!best || far < best.far) best = { id, far };
  }
  return best?.id ?? null;
}

/**
 * The word where an item lands if it is dropped at a frame, or null if it has nowhere to go. Two of
 * a kind never share a word, and a transition only goes where the picture changes.
 */
export function landingWord(
  plan: CameraPlanDoc,
  transcript: Transcript,
  clips: Clips,
  item: TimelineItem,
  frame: number,
): number | null {
  if (item.kind === "hook") return null;
  const taken = new Set(listOf(plan, item.kind).map((i) => i.at));
  taken.delete(item.at);
  const effect = item.kind === "effect" ? plan.effects?.find((e) => e.at === item.at) : undefined;
  const words = wordsOf(plan, transcript);
  const changes =
    effect && isTransition(effect.kind)
      ? words.filter((id, i) => {
          const before = words[i - 1];
          return (
            plan.pieces.some((p) => p.first === id) ||
            plan.covers.some((c) => c.first === id || c.last === before)
          );
        })
      : words;
  const free = changes.filter(
    (id) =>
      !taken.has(id) &&
      (!effect ||
        !isTransition(effect.kind) ||
        checkCameraEffects({ ...plan, effects: [{ ...effect, at: id }] }, transcript, clips)
          .length === 0),
  );
  return nearestWord(transcript, cutPieces(transcript, plan.pieces), free, frame, "start");
}

const withScenes = (
  plan: CameraPlanDoc,
  change: (scene: PanelScene) => PanelScene | null,
): CameraPlanDoc =>
  plan.panel
    ? {
        ...plan,
        panel: {
          ...plan.panel,
          scenes: plan.panel.scenes.flatMap((s) => change(s) ?? []).sort((a, b) => a.at - b.at),
        },
      }
    : plan;

/** Moves an item to another word; one that lasts until a word keeps lasting as many words. */
export function moveItem(
  plan: CameraPlanDoc,
  transcript: Transcript,
  item: TimelineItem,
  to: number,
): CameraPlanDoc {
  if (item.kind === "hook" || item.at === to || !keptWord(plan, to)) return plan;
  if (listOf(plan, item.kind).some((i) => i.at === to)) return plan;
  const words = wordsOf(plan, transcript);
  if (item.kind === "graphic") {
    // What comes in on each word goes as many words away as the graphic.
    const by = words.indexOf(to) - words.indexOf(item.at);
    const shift = (id: number) =>
      words[Math.min(words.length - 1, Math.max(0, words.indexOf(id) + by))] ?? to;
    const graphics = (plan.graphics ?? [])
      .map((g) => (g.at === item.at ? rewordGraphic(g, to, shift(g.until), shift) : g))
      .sort((a, b) => a.at - b.at);
    return { ...plan, graphics };
  }
  if (item.kind === "scene" || item.kind === "demo") {
    const by = words.indexOf(to) - words.indexOf(item.at);
    const shift = (id: number) =>
      words[Math.min(words.length - 1, Math.max(0, words.indexOf(id) + by))] ?? to;
    const all = item.kind === "scene" ? (plan.panel?.scenes ?? []) : (plan.demos ?? []);
    const old = all.find((i) => i.at === item.at);
    if (!old || clash(all, item.at, to, shift(old.until))) return plan;
    if (item.kind === "demo") {
      const demos = (plan.demos ?? [])
        .map((d) => (d.at === item.at ? { ...d, at: to, until: shift(d.until) } : d))
        .sort((a, b) => a.at - b.at);
      return { ...plan, demos };
    }
    return withScenes(plan, (s) =>
      s.at === item.at ? rewordScene(s, to, shift(s.until), shift) : s,
    );
  }
  const moved = <T extends { at: number; until?: number | null | undefined }>(
    list: readonly T[] | undefined,
  ): T[] =>
    (list ?? [])
      .map((i) => {
        if (i.at !== item.at) return i;
        if (i.until == null) return { ...i, at: to };
        const long = words.indexOf(i.until) - words.indexOf(i.at);
        const until = words[Math.min(words.length - 1, words.indexOf(to) + Math.max(0, long))];
        return { ...i, at: to, until: until ?? null };
      })
      .sort((a, b) => a.at - b.at);
  if (item.kind === "sign") return { ...plan, signs: moved(plan.signs) };
  if (item.kind === "big") return { ...plan, big: moved(plan.big) };
  if (item.kind === "label") return { ...plan, labels: moved(plan.labels) };
  if (item.kind === "camera") return { ...plan, camera: moved(plan.camera) };
  return { ...plan, effects: moved(plan.effects) };
}

/** The word an item lasts until if its end is dropped at a frame; null: it has no end to drag. */
export function endingWord(
  plan: CameraPlanDoc,
  transcript: Transcript,
  item: TimelineItem,
  frame: number,
): number | null {
  if (item.kind === "effect") return null;
  const from = item.kind === "hook" ? 0 : item.at;
  const words = wordsOf(plan, transcript).filter((id) => id >= from);
  return nearestWord(transcript, cutPieces(transcript, plan.pieces), words, frame, "end");
}

/** An item lasts until a word (included); null: its usual time. */
export function stretchItem(
  plan: CameraPlanDoc,
  item: TimelineItem,
  until: number | null,
): CameraPlanDoc {
  if (until !== null && !keptWord(plan, until)) return plan;
  if (item.kind === "effect") return plan;
  if (item.kind === "hook") return plan.hook ? { ...plan, hookUntil: until } : plan;
  if (until !== null && until < item.at) return plan;
  const { at, kind } = item;
  if (kind === "graphic") {
    if (until === null) return plan;
    const graphics = (plan.graphics ?? []).map((g) =>
      g.at === at ? rewordGraphic(g, at, until, (id) => (id <= until ? id : until)) : g,
    );
    return { ...plan, graphics };
  }
  if (kind === "scene") {
    if (until === null || clash(plan.panel?.scenes ?? [], at, at, until)) return plan;
    return withScenes(plan, (s) => (s.at === at ? rewordScene(s, at, until, (id) => id) : s));
  }
  if (kind === "demo") {
    if (until === null || clash(plan.demos ?? [], at, at, until)) return plan;
    return { ...plan, demos: (plan.demos ?? []).map((d) => (d.at === at ? { ...d, until } : d)) };
  }
  const ending = <T extends { at: number }>(list: readonly T[] | undefined): T[] =>
    (list ?? []).map((i) => (i.at === at ? { ...i, until } : i));
  if (kind === "sign") return { ...plan, signs: ending(plan.signs) };
  if (kind === "big") return { ...plan, big: ending(plan.big) };
  if (kind === "label") return { ...plan, labels: ending(plan.labels) };
  return { ...plan, camera: ending(plan.camera) };
}

/** Takes an item out; the text at the start, too. */
export function removeItem(plan: CameraPlanDoc, item: TimelineItem): CameraPlanDoc {
  if (item.kind === "hook") return { ...plan, hook: "", hookUntil: null };
  const rest = <T extends { at: number }>(list: readonly T[] | undefined): T[] =>
    (list ?? []).filter((i) => i.at !== item.at);
  if (item.kind === "scene") return withScenes(plan, (s) => (s.at === item.at ? null : s));
  if (item.kind === "demo") return { ...plan, demos: rest(plan.demos) };
  if (item.kind === "sign") return { ...plan, signs: rest(plan.signs) };
  if (item.kind === "big") return { ...plan, big: rest(plan.big) };
  if (item.kind === "label") return { ...plan, labels: rest(plan.labels) };
  if (item.kind === "graphic") return { ...plan, graphics: rest(plan.graphics) };
  if (item.kind === "camera") return { ...plan, camera: rest(plan.camera) };
  return { ...plan, effects: rest(plan.effects) };
}

/**
 * The words an edge of a piece takes in or leaves out if it is dragged `frames` (to the right, more
 * than 0): whole words of the recording, up to the pieces beside it, and at least one stays. Null:
 * it does not get to the next word.
 */
export function trimRange(
  plan: Pick<CameraPlanDoc, "pieces">,
  transcript: Transcript,
  first: number,
  edge: "start" | "end",
  frames: number,
): { first: number; last: number; keep: boolean } | null {
  const index = plan.pieces.findIndex((p) => p.first === first);
  const piece = plan.pieces[index];
  if (!piece) return null;
  const words = transcript.phrases.flatMap((p) => p.words);
  const low = edge === "start" ? (plan.pieces[index - 1]?.last ?? -1) + 1 : piece.first;
  const high =
    edge === "start" ? piece.last : (plan.pieces[index + 1]?.first ?? Number.POSITIVE_INFINITY) - 1;
  const now = edge === "start" ? piece.first : piece.last;
  const from = words.find((w) => w.id === now);
  if (!from) return null;
  const wanted = from[edge] + frames / EDIT_FPS;
  let to = from;
  for (const word of words) {
    if (word.id < low || word.id > high) continue;
    if (Math.abs(word[edge] - wanted) < Math.abs(to[edge] - wanted)) to = word;
  }
  if (to.id === now) return null;
  if (edge === "start") {
    return to.id > now
      ? { first: now, last: to.id - 1, keep: false }
      : { first: to.id, last: now - 1, keep: true };
  }
  return to.id < now
    ? { first: to.id + 1, last: now, keep: false }
    : { first: now + 1, last: to.id, keep: true };
}

export function trimPiece(
  plan: CameraPlanDoc,
  transcript: Transcript,
  first: number,
  edge: "start" | "end",
  frames: number,
): CameraHandResult | null {
  const range = trimRange(plan, transcript, first, edge, frames);
  return range && setWordsKept(plan, transcript, range, range.keep);
}
