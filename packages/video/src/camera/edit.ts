// Changing an on-camera cut by hand, from its text (ADR 0037, C3), and the captions it gets. Like the
// AI, the operator only chooses words that were said, in the order they were said: what is kept is a
// set of word numbers, and the pieces come out of it. No I/O.
import type { EditFormat } from "@radev/core";
import { EDIT_FPS } from "../edits/framing";
import { captionsOf, type EditCaptions, type EditVoiceSpoken } from "../edits/voice";
import type { Transcript } from "../transcript";
import { type CutPiece, phraseOfWord, wordFrame } from "./cut";
import { CAMERA_EFFECTS_MAX, type CameraEffectKind } from "./effects";
import { type CameraGraphic, rewordGraphic } from "./graphics";
import { CAMERA_LABEL_MAX, CAMERA_LABELS_MAX, type CameraLabel } from "./labels";
import type { MarkBox } from "./mark";
import { cameraSoundOf } from "./mix";
import type { CameraMotion } from "./motion";
import type { CameraMovementChoice } from "./movements";
import { CAMERA_MOVES_MAX, type CameraMove } from "./moves";
import {
  type CameraDemo,
  keepPanel,
  PANEL_DEMOS_MAX,
  PANEL_ITEMS,
  PANEL_SCENES_MAX,
  type PanelAsk,
  type PanelScene,
} from "./panel";
import {
  CAMERA_BIG_MAX,
  CAMERA_BIGS_MAX,
  CAMERA_CARD_MAX,
  CAMERA_MARK_MAX,
  CAMERA_SIGN_MAX,
  CAMERA_STEP_MAX,
  CAMERA_STEPS_MAX,
  CAMERA_TEXT_MAX,
  type CameraCatalog,
  type CameraPlanDoc,
  cardPhoto,
  coverOfWord,
  keptSilence,
  keptWord,
  strongWords,
} from "./plan";
import type { CameraStyle } from "./style";
import type { CameraTransitionChoice } from "./transitions";
import type { CameraType } from "./type";

type Piece = CameraPlanDoc["pieces"][number];

/** The longest a word can be written by hand. */
export const SPELLING_MAX = 40;

/** The first and last word of the phrase a word is in, or null. */
export function phraseRange(
  transcript: Transcript,
  id: number,
): { first: number; last: number } | null {
  const words = phraseOfWord(transcript, id)?.words;
  const first = words?.[0];
  const last = words?.at(-1);
  return first && last ? { first: first.id, last: last.id } : null;
}

/**
 * The pieces of a set of kept words: runs of words that follow each other inside a phrase, in the
 * order they were said. A piece keeps the AI's `why` of the piece it came from.
 */
export function piecesFromKept(
  transcript: Transcript,
  kept: ReadonlySet<number>,
  before: readonly Piece[],
): Piece[] {
  const pieces: Piece[] = [];
  for (const phrase of transcript.phrases) {
    let run: Piece | null = null;
    for (const word of phrase.words) {
      if (!kept.has(word.id)) {
        run = null;
        continue;
      }
      if (run) {
        run.last = word.id;
        continue;
      }
      const from = before.find((p) => word.id >= p.first && word.id <= p.last);
      run = { first: word.id, last: word.id, why: from?.why ?? "" };
      pieces.push(run);
    }
  }
  return pieces;
}

export type CameraHandResult =
  | { ok: true; plan: CameraPlanDoc; droppedCovers: number }
  | { ok: false; message: string };

/**
 * Takes out (`keep: false`) or brings back the words from `first` to `last`. A take whose words went
 * out goes with them (`droppedCovers` says how many), and so does a strong word.
 */
export function setWordsKept(
  plan: CameraPlanDoc,
  transcript: Transcript,
  range: { first: number; last: number },
  keep: boolean,
): CameraHandResult {
  const from = Math.min(range.first, range.last);
  const to = Math.max(range.first, range.last);
  const kept = new Set<number>();
  for (const phrase of transcript.phrases) {
    for (const { id } of phrase.words) {
      const touched = id >= from && id <= to;
      if (touched ? keep : keptWord(plan, id)) kept.add(id);
    }
  }
  if (kept.size === 0) return { ok: false, message: "El video no puede quedar sin palabras." };
  const pieces = piecesFromKept(transcript, kept, plan.pieces);
  const covers = plan.covers.filter((c) => kept.has(c.first) && kept.has(c.last));
  /** One that stayed until a word that went out goes back to its usual time. */
  const ends = <T extends { until?: number | null | undefined }>(text: T): T =>
    text.until != null && !kept.has(text.until) ? { ...text, until: null } : text;
  const signs = plan.signs?.filter((s) => kept.has(s.at)).map(ends);
  const labels = plan.labels?.filter((l) => kept.has(l.at)).map(ends);
  // A graphic stays while the words it starts and ends on do; what came in on another one that went
  // out, with it.
  const graphics = plan.graphics
    ?.filter((g) => kept.has(g.at) && kept.has(g.until))
    .map((g) => rewordGraphic(g, g.at, g.until, (id) => (kept.has(id) ? id : null)));
  const steps = plan.steps?.filter((s) => kept.has(s.at));
  const big = plan.big?.filter((b) => kept.has(b.at)).map(ends);
  // The comparison goes if a thing it compares went out; the «≠», if its word did.
  const compare =
    plan.compare && kept.has(plan.compare.a.at) && kept.has(plan.compare.b.at)
      ? {
          ...plan.compare,
          versus:
            plan.compare.versus !== null && kept.has(plan.compare.versus)
              ? plan.compare.versus
              : null,
        }
      : plan.compare === undefined
        ? undefined
        : null;
  const camera = plan.camera
    ?.filter((m) => kept.has(m.at))
    .map((m) => (m.until !== null && !kept.has(m.until) ? { ...m, until: null } : m));
  const effects = plan.effects?.filter((e) => kept.has(e.at));
  const next = {
    ...plan,
    pieces,
    covers,
    ...(signs ? { signs } : {}),
    ...(steps ? { steps } : {}),
    ...(big ? { big } : {}),
    ...(camera ? { camera } : {}),
    ...(effects ? { effects } : {}),
    ...(labels ? { labels } : {}),
    ...(graphics ? { graphics } : {}),
    ...(plan.panel ? { panel: keepPanel(plan.panel, kept) } : {}),
    ...(plan.demos ? { demos: plan.demos.filter((d) => kept.has(d.at) && kept.has(d.until)) } : {}),
    ...(plan.hookUntil != null && !kept.has(plan.hookUntil) ? { hookUntil: null } : {}),
    ...(compare !== undefined ? { compare } : {}),
    ...(plan.mark && !kept.has(plan.mark.at) ? { mark: null } : {}),
  };
  return {
    ok: true,
    plan: { ...next, strong: [...strongWords(next, transcript)] },
    droppedCovers: plan.covers.length - covers.length,
  };
}

/**
 * Puts a sign on a word that stayed, saying `text` (cut to fit), instead of a sign that was there.
 * Unchanged if the word is not in the video.
 */
export function addSign(plan: CameraPlanDoc, at: number, text: string): CameraPlanDoc {
  const clean = text.trim().replace(/\s+/g, " ").slice(0, CAMERA_SIGN_MAX).trim();
  if (!clean || !keptWord(plan, at)) return plan;
  const signs = [...(plan.signs ?? []).filter((s) => s.at !== at), { at, text: clean }];
  return { ...plan, signs: signs.sort((a, b) => a.at - b.at) };
}

/** Changes what the sign on a word says; empty takes the sign out. */
export function setSignText(plan: CameraPlanDoc, at: number, text: string): CameraPlanDoc {
  const clean = text.replace(/\s+/g, " ").slice(0, CAMERA_SIGN_MAX);
  if (!clean.trim()) return removeSign(plan, at);
  return {
    ...plan,
    signs: (plan.signs ?? []).map((s) => (s.at === at ? { ...s, text: clean } : s)),
  };
}

export function removeSign(plan: CameraPlanDoc, at: number): CameraPlanDoc {
  return { ...plan, signs: (plan.signs ?? []).filter((s) => s.at !== at) };
}

/**
 * Puts a big word behind the person (C7) on a word that stayed, instead of the one that was there.
 * Unchanged if the word is not in the video or there are too many.
 */
export function addBig(plan: CameraPlanDoc, at: number, text: string): CameraPlanDoc {
  const clean = text.trim().replace(/\s+/g, " ").slice(0, CAMERA_BIG_MAX).trim();
  const others = (plan.big ?? []).filter((b) => b.at !== at);
  if (!clean || !keptWord(plan, at) || others.length >= CAMERA_BIGS_MAX) return plan;
  return { ...plan, big: [...others, { at, text: clean }].sort((a, b) => a.at - b.at) };
}

/** Changes what the big word on a word says; empty takes it out. */
export function setBigText(plan: CameraPlanDoc, at: number, text: string): CameraPlanDoc {
  const clean = text.replace(/\s+/g, " ").slice(0, CAMERA_BIG_MAX);
  if (!clean.trim()) return removeBig(plan, at);
  return { ...plan, big: (plan.big ?? []).map((b) => (b.at === at ? { ...b, text: clean } : b)) };
}

export function removeBig(plan: CameraPlanDoc, at: number): CameraPlanDoc {
  return { ...plan, big: (plan.big ?? []).filter((b) => b.at !== at) };
}

/** How the video looks (C9): with movement, or sober. */
export const setCameraStyle = (plan: CameraPlanDoc, style: CameraStyle): CameraPlanDoc => ({
  ...plan,
  style,
});

/** The types of its texts (ADR 0047). */
export const setCameraType = (plan: CameraPlanDoc, type: CameraType): CameraPlanDoc => ({
  ...plan,
  type,
});

/** How its texts come in (ADR 0048). */
export const setCameraMotion = (plan: CameraPlanDoc, motion: CameraMotion): CameraPlanDoc => ({
  ...plan,
  motion,
});

/** What happens on some of its cuts (ADR 0052). */
export const setCameraTransition = (
  plan: CameraPlanDoc,
  transition: CameraTransitionChoice,
): CameraPlanDoc => ({ ...plan, transition });

/** How the camera keeps moving (ADR 0052). */
export const setCameraMovement = (
  plan: CameraPlanDoc,
  movement: CameraMovementChoice,
): CameraPlanDoc => ({ ...plan, movement });

/** Changes the camera's decision on a word, or adds one there (ADR 0053, D3). */
export function setCameraMove(
  plan: CameraPlanDoc,
  at: number,
  change: Partial<Omit<CameraMove, "at">>,
): CameraPlanDoc {
  const moves = plan.camera ?? [];
  const old = moves.find((m) => m.at === at);
  if (!keptWord(plan, at) || (!old && moves.length >= CAMERA_MOVES_MAX)) return plan;
  const fresh = {
    at,
    zoom: 1.3,
    arrive: "glide",
    until: null,
    point: null,
    feel: "still",
  } as const;
  const move: CameraMove = { ...fresh, why: "", ...old, ...change };
  const camera = [...moves.filter((m) => m.at !== at), move].sort((a, b) => a.at - b.at);
  return { ...plan, camera };
}

export const removeCameraMove = (plan: CameraPlanDoc, at: number): CameraPlanDoc => ({
  ...plan,
  camera: (plan.camera ?? []).filter((m) => m.at !== at),
});

/** Changes the free text on a word, or puts one there, up, saying `text` (ADR 0053, D3). */
export function setCameraLabel(
  plan: CameraPlanDoc,
  at: number,
  change: Partial<Omit<CameraLabel, "at">>,
): CameraPlanDoc {
  const labels = plan.labels ?? [];
  const old = labels.find((l) => l.at === at);
  if (!keptWord(plan, at) || (!old && (!change.text || labels.length >= CAMERA_LABELS_MAX)))
    return plan;
  const fresh = { at, until: null, text: "", x: 0.5, y: 0.2, size: "medium", why: "" } as const;
  const label: CameraLabel = { ...fresh, ...old, ...change };
  const text = label.text.replace(/\s+/g, " ").slice(0, CAMERA_LABEL_MAX);
  if (!text.trim()) return removeCameraLabel(plan, at);
  return {
    ...plan,
    labels: [...labels.filter((l) => l.at !== at), { ...label, text }].sort((a, b) => a.at - b.at),
  };
}

export const removeCameraLabel = (plan: CameraPlanDoc, at: number): CameraPlanDoc => ({
  ...plan,
  labels: (plan.labels ?? []).filter((l) => l.at !== at),
});

/** Changes where a graphic goes or how big it is, or what one of its texts says (ADR 0053, D5). */
export function setGraphic(
  plan: CameraPlanDoc,
  at: number,
  change: Partial<Pick<CameraGraphic, "x" | "y" | "width">>,
): CameraPlanDoc {
  const graphics = (plan.graphics ?? []).map((g) => (g.at === at ? { ...g, ...change } : g));
  return { ...plan, graphics };
}

/** Empty takes the text out, unless it is the only thing there. */
export function setGraphicText(
  plan: CameraPlanDoc,
  at: number,
  index: number,
  text: string,
): CameraPlanDoc {
  const clean = text.replace(/\s+/g, " ").slice(0, 60);
  const graphics = (plan.graphics ?? []).map((g) => {
    if (g.at !== at || !g.design) return g;
    const elements = g.design.elements.flatMap((e, i) => {
      if (i !== index || e.kind !== "text") return [e];
      return clean.trim() ? [{ ...e, text: clean }] : [];
    });
    return elements.length > 0 ? { ...g, design: { ...g.design, elements } } : g;
  });
  return { ...plan, graphics };
}

/** Changes the effect on a word, or puts one there (ADR 0053, D3); the reason was of the other one. */
export function setCameraEffect(
  plan: CameraPlanDoc,
  at: number,
  kind: CameraEffectKind,
): CameraPlanDoc {
  const others = (plan.effects ?? []).filter((e) => e.at !== at);
  if (!keptWord(plan, at) || others.length >= CAMERA_EFFECTS_MAX) return plan;
  return { ...plan, effects: [...others, { at, kind, why: "" }].sort((a, b) => a.at - b.at) };
}

export const removeCameraEffect = (plan: CameraPlanDoc, at: number): CameraPlanDoc => ({
  ...plan,
  effects: (plan.effects ?? []).filter((e) => e.at !== at),
});

/** The word where the logo comes in beside the face, or null: none. */
export const setLogoAt = (plan: CameraPlanDoc, logoAt: number | null): CameraPlanDoc =>
  logoAt === null || keptWord(plan, logoAt) ? { ...plan, logoAt } : plan;

/** The text at the start behind the person, like the big words, or in front. */
export const setHookBehind = (plan: CameraPlanDoc, hookBehind: boolean): CameraPlanDoc => ({
  ...plan,
  hookBehind,
});

/**
 * Puts a step on a word that stayed, saying `text` (cut to fit), instead of a step that was there
 * (C6a). Unchanged if the word is not in the video or the list is full.
 */
export function addStep(plan: CameraPlanDoc, at: number, text: string): CameraPlanDoc {
  const clean = text.trim().replace(/\s+/g, " ").slice(0, CAMERA_STEP_MAX).trim();
  const others = (plan.steps ?? []).filter((s) => s.at !== at);
  if (!clean || !keptWord(plan, at) || others.length >= CAMERA_STEPS_MAX) return plan;
  return { ...plan, steps: [...others, { at, text: clean }].sort((a, b) => a.at - b.at) };
}

/** Changes what the step on a word says; empty takes the step out. */
export function setStepText(plan: CameraPlanDoc, at: number, text: string): CameraPlanDoc {
  const clean = text.replace(/\s+/g, " ").slice(0, CAMERA_STEP_MAX);
  if (!clean.trim()) return removeStep(plan, at);
  return {
    ...plan,
    steps: (plan.steps ?? []).map((s) => (s.at === at ? { ...s, text: clean } : s)),
  };
}

export function removeStep(plan: CameraPlanDoc, at: number): CameraPlanDoc {
  return { ...plan, steps: (plan.steps ?? []).filter((s) => s.at !== at) };
}

/** The cover of the video over a word, if any: a card shows what the video showed there. */
const coverOver = (plan: CameraPlanDoc, at: number) =>
  plan.covers.find((c) => at >= c.first && at <= c.last);

/**
 * Compares the thing named at `a` with the one named at `b` (C6b), both words in the video, `a`
 * first; each card says what is said there (cut to fit) and shows what the take over that word
 * shows, if there is one. Unchanged if the words do not fit.
 */
export function setCompare(
  plan: CameraPlanDoc,
  catalog: CameraCatalog,
  cards: { a: { at: number; text: string }; b: { at: number; text: string } },
): CameraPlanDoc {
  const { a, b } = cards;
  if (b.at <= a.at || !keptWord(plan, a.at) || !keptWord(plan, b.at)) return plan;
  const card = ({ at, text }: { at: number; text: string }) => ({
    at,
    text: text.trim().replace(/\s+/g, " ").slice(0, CAMERA_CARD_MAX).trim(),
    photo: cardPhoto(catalog, coverOver(plan, at)?.moment ?? null),
  });
  return { ...plan, compare: { a: card(a), b: card(b), versus: null } };
}

/** Changes what a card says; empty: only its photo. */
export function setCardText(plan: CameraPlanDoc, side: "a" | "b", text: string): CameraPlanDoc {
  if (!plan.compare) return plan;
  const clean = text.replace(/\s+/g, " ").slice(0, CAMERA_CARD_MAX);
  return { ...plan, compare: { ...plan.compare, [side]: { ...plan.compare[side], text: clean } } };
}

/** Shows another moment of the catalog on a card; null: no photo. */
export function setCardPhoto(
  plan: CameraPlanDoc,
  catalog: CameraCatalog,
  side: "a" | "b",
  momentId: string | null,
): CameraPlanDoc {
  if (!plan.compare) return plan;
  const photo = cardPhoto(catalog, momentId);
  if (momentId !== null && !photo) return plan;
  return { ...plan, compare: { ...plan.compare, [side]: { ...plan.compare[side], photo } } };
}

/** The «≠» lands on a word after both things (in the video); null takes it out. */
export function setVersus(plan: CameraPlanDoc, at: number | null): CameraPlanDoc {
  if (!plan.compare) return plan;
  if (at !== null && (at <= plan.compare.b.at || !keptWord(plan, at))) return plan;
  return { ...plan, compare: { ...plan.compare, versus: at } };
}

export const removeCompare = (plan: CameraPlanDoc): CameraPlanDoc => ({ ...plan, compare: null });

/** The big text at the start or the end card's phrase, as the operator writes it; empty: none. */
export function setCameraText(
  plan: CameraPlanDoc,
  text: "hook" | "closing",
  value: string,
): CameraPlanDoc {
  const clean = value.replace(/\s+/g, " ").slice(0, CAMERA_TEXT_MAX);
  return { ...plan, [text]: clean.trim() ? clean : null };
}

/**
 * The plan as it is saved: the texts the operator was typing, without spaces at the ends (the
 * schema would refuse them otherwise).
 */
export function tidyCameraTexts(plan: CameraPlanDoc): CameraPlanDoc {
  const tidy = (text: string | null | undefined) =>
    text === undefined ? undefined : text?.trim() || null;
  return {
    ...plan,
    ...(plan.hook !== undefined ? { hook: tidy(plan.hook) } : {}),
    ...(plan.closing !== undefined ? { closing: tidy(plan.closing) } : {}),
    ...(plan.panel
      ? {
          panel: {
            ...plan.panel,
            chapters: plan.panel.chapters.filter((c) => c.text.trim().length > 0),
          },
        }
      : {}),
    ...(plan.signs
      ? {
          signs: plan.signs
            .map((s) => ({ ...s, text: s.text.trim() }))
            .filter((s) => s.text.length > 0),
        }
      : {}),
    ...(plan.big
      ? {
          big: plan.big
            .map((b) => ({ ...b, text: b.text.trim() }))
            .filter((b) => b.text.length > 0),
        }
      : {}),
    ...(plan.compare
      ? {
          compare: {
            ...plan.compare,
            a: { ...plan.compare.a, text: plan.compare.a.text.trim() },
            b: { ...plan.compare.b, text: plan.compare.b.text.trim() },
          },
        }
      : {}),
    ...(plan.steps
      ? {
          steps: plan.steps
            .map((s) => ({ ...s, text: s.text.trim() }))
            .filter((s) => s.text.length > 0),
        }
      : {}),
  };
}

/** Changes the sound (C4c): the beat, the silence or a setting. */
export function setCameraSound(
  plan: CameraPlanDoc,
  change: Partial<NonNullable<CameraPlanDoc["sound"]>>,
): CameraPlanDoc {
  return { ...plan, sound: { ...cameraSoundOf(plan), ...change } };
}

/** The rhythm comes in on that word (it has to be in the video). */
export const setBeat = (plan: CameraPlanDoc, id: number): CameraPlanDoc =>
  keptWord(plan, id) ? setCameraSound(plan, { beatAt: id }) : plan;

/** No music over those words (both in the video): the rhythm comes back with the next piece. */
export function setSilence(
  plan: CameraPlanDoc,
  range: { first: number; last: number },
): CameraPlanDoc {
  const silence = keptSilence(plan, {
    first: Math.min(range.first, range.last),
    last: Math.max(range.first, range.last),
  });
  return silence ? setCameraSound(plan, { silence }) : plan;
}

/** Whether a take covers any of the words from `first` to `last`. */
const overlaps = (cover: { first: number; last: number }, range: { first: number; last: number }) =>
  cover.first <= range.last && cover.last >= range.first;

/**
 * Puts a moment of the catalog over the words from `first` to `last` (both have to be in the
 * video), instead of any take that was over them.
 */
export function setCover(
  plan: CameraPlanDoc,
  catalog: CameraCatalog,
  range: { first: number; last: number },
  momentId: string,
): CameraHandResult {
  const first = Math.min(range.first, range.last);
  const last = Math.max(range.first, range.last);
  const moment = catalog.moments.find((m) => m.id === momentId);
  if (!moment) return { ok: false, message: "Esa toma ya no está." };
  if (!keptWord(plan, first) || !keptWord(plan, last)) {
    return { ok: false, message: "Elegí palabras que estén en el video." };
  }
  const kept = plan.covers.filter((c) => !overlaps(c, { first, last }));
  const cover = {
    first,
    last,
    moment: moment.id,
    from: moment.from,
    link: "same" as const,
    // Changing the take keeps how it was shown.
    split: plan.covers.find((c) => overlaps(c, { first, last }))?.split ?? false,
    why: "Elegida a mano.",
    asset: moment.clip,
    focus: moment.focus,
    shows: moment.shows,
  };
  const covers = [...kept, cover].sort((a, b) => a.first - b.first);
  return {
    ok: true,
    plan: { ...plan, covers, ...withoutMarkOn(plan, { first, last }) },
    droppedCovers: plan.covers.length - kept.length,
  };
}

/**
 * Shows the take over a word in split screen (C8), with the person in sight, or over all the frame.
 * Unchanged if it has the circle: that goes on the whole take.
 */
export function setCoverSplit(plan: CameraPlanDoc, at: number, split: boolean): CameraPlanDoc {
  const cover = coverOfWord(plan, at);
  if (!cover || (split && plan.mark && coverOfWord(plan, plan.mark.at) === cover)) return plan;
  return { ...plan, covers: plan.covers.map((c) => (c === cover ? { ...c, split } : c)) };
}

/** Takes out the takes over any of those words: the person is seen there. */
export function removeCovers(
  plan: CameraPlanDoc,
  range: { first: number; last: number },
): CameraPlanDoc {
  const span = {
    first: Math.min(range.first, range.last),
    last: Math.max(range.first, range.last),
  };
  const covers = plan.covers.filter((c) => !overlaps(c, span));
  return covers.length === plan.covers.length
    ? plan
    : { ...plan, covers, ...withoutMarkOn(plan, span) };
}

/** The circle goes if its take changes or goes (C6c): it was marked on that take. */
function withoutMarkOn(
  plan: CameraPlanDoc,
  span: { first: number; last: number },
): Partial<CameraPlanDoc> {
  const { mark } = plan;
  if (!mark) return {};
  // Its take is touched (it goes or changes), or a new one goes over its word.
  const take = coverOfWord(plan, mark.at);
  const touched = take ? overlaps(take, span) : mark.at >= span.first && mark.at <= span.last;
  return touched ? { mark: null } : {};
}

/**
 * A circle over something seen in the take over a word that stayed (C6c), instead of the one
 * there was. It is not drawn until its place is marked (`setMarkBox`), unless it is the same word.
 */
export function setMark(plan: CameraPlanDoc, at: number, what: string): CameraPlanDoc {
  const clean = what.trim().replace(/\s+/g, " ").slice(0, CAMERA_MARK_MAX).trim();
  if (!clean || !keptWord(plan, at) || !coverOfWord(plan, at)) return plan;
  const box = plan.mark?.at === at ? plan.mark.box : null;
  return { ...setCoverSplit(plan, at, false), mark: { at, what: clean, box } };
}

/** Where the circle goes, in the take; null: not drawn. */
export function setMarkBox(plan: CameraPlanDoc, box: MarkBox | null): CameraPlanDoc {
  return plan.mark ? { ...plan, mark: { ...plan.mark, box } } : plan;
}

export const removeMark = (plan: CameraPlanDoc): CameraPlanDoc => ({ ...plan, mark: null });

/** How a word is written in the captions: corrected by hand or by the AI, or as it was heard. */
export function spelledWord(
  plan: Pick<CameraPlanDoc, "spelling">,
  transcript: Transcript,
  id: number,
): string {
  const fixed = plan.spelling.find((s) => s.id === id)?.word;
  return fixed ?? phraseOfWord(transcript, id)?.words.find((w) => w.id === id)?.word ?? "";
}

/**
 * Writes a word another way in the captions (the sound does not change). Empty, or as it was
 * heard, goes back to what was heard.
 */
export function spellWord(
  plan: CameraPlanDoc,
  transcript: Transcript,
  id: number,
  text: string,
): CameraPlanDoc {
  const heard = phraseOfWord(transcript, id)?.words.find((w) => w.id === id)?.word;
  if (heard === undefined) return plan;
  const word = text.trim().replace(/\s+/g, " ").slice(0, SPELLING_MAX);
  const spelling = plan.spelling.filter((s) => s.id !== id);
  if (word !== "" && word !== heard) spelling.push({ id, word });
  spelling.sort((a, b) => a.id - b.id);
  return { ...plan, spelling };
}

/** Marks a word that stayed as the strong one of its phrase, or unmarks it. */
export function toggleStrong(
  plan: CameraPlanDoc,
  transcript: Transcript,
  id: number,
): CameraPlanDoc {
  const current = strongWords(plan, transcript);
  if (current.has(id)) return { ...plan, strong: [...current].filter((s) => s !== id) };
  const phrase = phraseOfWord(transcript, id);
  if (!phrase || !keptWord(plan, id)) return plan;
  const others = [...current].filter((s) => !phrase.words.some((w) => w.id === s));
  return { ...plan, strong: [...others, id].sort((a, b) => a - b) };
}

/** A caption word on the video's timeline (`part`: the piece it is in). */
export type CameraCaptionWord = EditVoiceSpoken & {
  id: number;
  strong: boolean;
  /** A big text is saying it: the captions do not. */
  hidden?: boolean;
};

/** The words that stayed, as the captions show them, in seconds of the video. */
export function cameraCaptionWords(
  plan: Pick<CameraPlanDoc, "pieces" | "spelling" | "strong">,
  transcript: Transcript,
  pieces: readonly CutPiece[],
): CameraCaptionWord[] {
  const strong = strongWords(plan, transcript);
  const words: CameraCaptionWord[] = [];
  for (const [part, piece] of pieces.entries()) {
    for (const phrase of transcript.phrases) {
      for (const { id } of phrase.words) {
        if (id < piece.first || id > piece.last) continue;
        const start = wordFrame(transcript, pieces, id, "start");
        const end = wordFrame(transcript, pieces, id, "end");
        const word = spelledWord(plan, transcript, id);
        if (start === null || end === null || word === "") continue;
        words.push({
          id,
          word,
          start: start / EDIT_FPS,
          end: Math.max(end, start + 1) / EDIT_FPS,
          part,
          strong: strong.has(id),
        });
      }
    }
  }
  return words;
}

/**
 * The captions of an on-camera video: on by default, because the voice is the recording's. The sober
 * style (C9) starts with them small, a bit higher.
 */
export const cameraCaptionsOf = (
  plan: Pick<CameraPlanDoc, "captions" | "style">,
  format: EditFormat,
): EditCaptions =>
  plan.style === "sober" && !plan.captions
    ? { show: true, y: format === "9x16" ? 0.65 : 0.84, size: "small" }
    : captionsOf(plan, format, "uploaded");

/** Puts a scene on the panel (ADR 0054), or changes nothing if it does not fit there. */
export function addScene(plan: CameraPlanDoc, scene: PanelScene): CameraPlanDoc {
  const { scenes, chapters } = plan.panel ?? { scenes: [], chapters: [] };
  const over = scenes.some((s) => scene.at <= s.until && scene.until >= s.at);
  if (over || scenes.length >= PANEL_SCENES_MAX || !keptWord(plan, scene.at)) return plan;
  return {
    ...plan,
    panel: { scenes: [...scenes, scene].sort((a, b) => a.at - b.at), chapters },
  };
}

/**
 * Shows a real picture on the panel over some words (ADR 0054): what was there makes room for it,
 * and what the AI asked for on those words is done. A take is seen from its start.
 */
export function showPicture(
  plan: CameraPlanDoc,
  { at, until, frame }: Omit<PanelAsk, "what">,
  catalog: CameraCatalog,
  moment: string,
): CameraPlanDoc {
  const photo = cardPhoto(catalog, moment);
  if (!photo) return plan;
  const from = catalog.moments.find((m) => m.id === moment)?.from ?? 0;
  const { scenes, chapters } = plan.panel ?? { scenes: [], chapters: [] };
  const lastKept = plan.pieces.reduce((last, p) => {
    const inside = Math.min(p.last, at - 1);
    return inside >= p.first ? Math.max(last, inside) : last;
  }, -1);
  const fits = (scene: PanelScene) =>
    scene.items.length >= PANEL_ITEMS[scene.kind][0] && scene.until >= scene.at ? [scene] : [];
  const room = scenes.flatMap((scene) => {
    if (scene.until < at || scene.at > until) return [scene];
    const after = scene.items.filter((item) => item.at > until);
    return [
      ...fits({ ...scene, until: lastKept, items: scene.items.filter((item) => item.at < at) }),
      ...fits({ ...scene, at: after[0]?.at ?? scene.until + 1, title: "", items: after }),
    ];
  });
  const next = addScene(
    { ...plan, panel: { scenes: room, chapters } },
    {
      kind: "show",
      at,
      until,
      title: "",
      frame,
      captions: true,
      items: [{ at, text: "", icon: null, photo: { ...photo, second: from } }],
    },
  );
  if (!next.panel?.scenes.some((s) => s.at === at && s.kind === "show")) return plan;
  return dropAsk(next, at);
}

/** Forgets something the AI asked for: it is there, or there is no picture of it. */
export const dropAsk = (plan: CameraPlanDoc, at: number): CameraPlanDoc =>
  plan.asks ? { ...plan, asks: plan.asks.filter((ask) => ask.at !== at) } : plan;

/** Changes a scene; one left without its least number of items stays as it was. */
export function setScene(
  plan: CameraPlanDoc,
  at: number,
  change: Partial<Omit<PanelScene, "at" | "until">>,
): CameraPlanDoc {
  if (!plan.panel) return plan;
  const scenes = plan.panel.scenes.map((scene) => {
    if (scene.at !== at) return scene;
    const next = { ...scene, ...change };
    const [least, most] = PANEL_ITEMS[next.kind];
    return next.items.length < least || next.items.length > most ? scene : next;
  });
  return { ...plan, panel: { ...plan.panel, scenes } };
}

/** What is said, done on the picture (ADR 0054). */
export function addDemo(plan: CameraPlanDoc, demo: CameraDemo): CameraPlanDoc {
  const demos = plan.demos ?? [];
  const over = demos.some((d) => demo.at <= d.until && demo.until >= d.at);
  if (over || demos.length >= PANEL_DEMOS_MAX || !keptWord(plan, demo.at)) return plan;
  return { ...plan, demos: [...demos, demo].sort((a, b) => a.at - b.at) };
}
