// The cut of an on-camera video (ADR 0037, C2): what stays of the talk and which take goes over which
// words. The AI answers with word numbers of the transcript, never with text: it cannot put words in
// anybody's mouth. No I/O: asking and saving is the worker's.
import { EDIT_MAX_SECONDS, EDIT_MIN_SECONDS } from "@radev/core";
import { z } from "zod";
import { EDIT_FPS } from "../edits/framing";
import { editPlanSchema } from "../edits/plan";
import type { Transcript } from "../transcript";
import { cutCovers, cutPieces, cutSeconds, MIN_COVER_SECONDS, phraseOfWord } from "./cut";

const focusSchema = z.enum(["left", "center", "right", "sides"]);

/** What the AI sees in the filler takes, moment by moment, before choosing anything. */
export const cameraCatalogAnswerSchema = z.object({
  moments: z
    .array(
      z.object({
        /** The take's short name (`v2`, `f1`). */
        clip: z.string().max(12),
        from: z.number().min(0),
        to: z.number().min(0),
        /** Only what is seen. */
        shows: z.string().max(200),
        /** Words somebody would say while this is on screen. */
        goesWith: z.array(z.string().max(40)).max(10),
        steady: z.boolean(),
        /** Where what matters is (`sides`: two things, one on each side). */
        focus: focusSchema,
      }),
    )
    .min(1)
    .max(120),
});
export type CameraCatalogAnswer = z.infer<typeof cameraCatalogAnswerSchema>;

/** The `catalog` document: it grows when takes are added, so each one is looked at once. */
export const cameraCatalogSchema = z.object({
  clips: z.array(
    z.object({
      assetId: z.string().min(1),
      ref: z.string().min(1),
      /** null in a photo. */
      seconds: z.number().positive().nullable(),
    }),
  ),
  moments: z.array(
    cameraCatalogAnswerSchema.shape.moments.element.extend({
      /** `v2.1`: the first moment of take v2. */
      id: z.string().min(1),
    }),
  ),
});
export type CameraCatalog = z.infer<typeof cameraCatalogSchema>;
export type CameraClip = CameraCatalog["clips"][number];

/** A moment shorter than this is not worth showing. */
const MIN_MOMENT_SECONDS = 0.5;

/**
 * The catalog with the takes just looked at, without those that are gone. What does not exist (an
 * unknown take, a second past its end) is dropped or cut here: nobody has to be asked again.
 */
export function mergeCatalog(
  before: CameraCatalog | null,
  clips: readonly CameraClip[],
  answer: CameraCatalogAnswer | null,
): CameraCatalog {
  const known = new Set(before?.clips.map((c) => c.assetId));
  const kept = clips.filter((c) => known.has(c.assetId));
  const added = clips.filter((c) => !known.has(c.assetId));
  const moments = (before?.moments ?? []).filter((m) => kept.some((c) => c.ref === m.clip));
  for (const clip of added) {
    const seen = (answer?.moments ?? [])
      .filter((m) => m.clip === clip.ref)
      .map((m) =>
        clip.seconds === null
          ? { ...m, from: 0, to: 0 }
          : { ...m, to: Math.min(m.to, clip.seconds) },
      )
      .filter((m) => clip.seconds === null || m.to - m.from >= MIN_MOMENT_SECONDS);
    moments.push(...seen.map((m, i) => ({ ...m, id: `${clip.ref}.${i + 1}` })));
  }
  return { clips: [...clips], moments };
}

/** The takes nobody looked at yet. */
export const uncataloguedClips = (
  before: CameraCatalog | null,
  clips: readonly CameraClip[],
): CameraClip[] => clips.filter((c) => !before?.clips.some((b) => b.assetId === c.assetId));

const wordRange = { first: z.number().int().min(0), last: z.number().int().min(0) };

const pieceSchema = z.object({ ...wordRange, why: z.string().max(240) });
const spellingSchema = z.object({ id: z.number().int().min(0), word: z.string().min(1).max(40) });

/** What the AI answers. */
export const cameraPlanAnswerSchema = z.object({
  idea: z.string().min(1).max(400),
  /** What stays, in the order it was said. */
  pieces: z.array(pieceSchema).min(1).max(60),
  /** A take over the image while the voice goes on. */
  covers: z
    .array(
      z.object({
        ...wordRange,
        /** The id of a moment of the catalog. */
        moment: z.string().max(16),
        /** The second of the take where it starts. */
        from: z.number().min(0),
        /**
         * `same`: it shows what is said. `related`: the material or the result of what is said,
         * never another action of the same process (cutting cloth is not «seams»).
         */
        link: z.enum(["same", "related"]),
        why: z.string().max(240),
      }),
    )
    .max(40),
  /** Accents, capitals and punctuation of the words that need them. */
  spelling: z.array(spellingSchema).max(400),
  /** The word with most weight of a phrase, at most one per phrase: bigger in the captions (C3). */
  strong: z.array(z.number().int().min(0)).max(40),
  /** What was taken out and why, for the operator. */
  removed: z.array(z.string().max(240)).max(20),
  /** Words that sound misheard, or something missing. */
  doubts: z.array(z.string().max(240)).max(12),
});
export type CameraPlanAnswer = z.infer<typeof cameraPlanAnswerSchema>;

/** A cover as it is kept: the take's short name instead of the catalog's number. */
const coverSchema = cameraPlanAnswerSchema.shape.covers.element.extend({
  asset: z.string().min(1),
  focus: focusSchema,
  shows: z.string(),
});
export type CameraCover = z.infer<typeof coverSchema>;

/** The `plan` document of an on-camera edit. */
export const cameraPlanDocSchema = z.object({
  idea: z.string().min(1),
  pieces: z.array(pieceSchema).min(1),
  covers: z.array(coverSchema),
  spelling: z.array(spellingSchema),
  /** Cuts made before C3 have none. */
  strong: z.array(z.number().int().min(0)).optional(),
  /** Where the face is in the recording (0 to 1), marked by the operator; without it, `DEFAULT_FACE`. */
  face: z.object({ x: z.number().min(0).max(1), y: z.number().min(0).max(1) }).optional(),
  /** The captions as the operator left them; without them, the default (`cameraCaptionsOf`). */
  captions: editPlanSchema.shape.captions,
  removed: z.array(z.string()),
  doubts: z.array(z.string()),
  /** The recording whose words the numbers are (`edit_assets.id`): another one voids the cut. */
  assetId: z.string().min(1),
  /** What the operator asked for, if this cut comes from a note. */
  request: z.string().nullable(),
});
export type CameraPlanDoc = z.infer<typeof cameraPlanDocSchema>;
export type CameraCut = Pick<CameraPlanDoc, "pieces" | "covers">;

/** The words that stay. */
export const keptWord = (plan: Pick<CameraPlanDoc, "pieces">, id: number) =>
  plan.pieces.some((p) => id >= p.first && id <= p.last);

/**
 * The strong words that count: of words that stayed, the first one of each phrase, in order. What
 * the AI or an old version marked beyond that is ignored, not refused.
 */
export function strongWords(
  plan: Pick<CameraPlanDoc, "pieces" | "strong">,
  transcript: Transcript,
): Set<number> {
  const strong = new Set<number>();
  const phrases = new Set<Transcript["phrases"][number]>();
  for (const id of [...new Set(plan.strong ?? [])].sort((a, b) => a - b)) {
    const phrase = phraseOfWord(transcript, id);
    if (!phrase || phrases.has(phrase) || !keptWord(plan, id)) continue;
    phrases.add(phrase);
    strong.add(id);
  }
  return strong;
}

/** The letters of a word, without accents or signs: what a correction cannot change. */
const letters = (word: string) =>
  word
    .normalize("NFD")
    .replace(/[^\p{L}\p{N}]/gu, "")
    .toLowerCase();

/** Two pieces that follow each other in the same phrase are one: cutting there repeats a sound. */
function joinPieces(transcript: Transcript, pieces: CameraPlanAnswer["pieces"]) {
  const joined: CameraPlanAnswer["pieces"] = [];
  for (const piece of pieces) {
    const last = joined.at(-1);
    const follows =
      last &&
      piece.first === last.last + 1 &&
      phraseOfWord(transcript, piece.first) === phraseOfWord(transcript, last.last);
    if (follows) joined[joined.length - 1] = { ...last, last: piece.last };
    else joined.push(piece);
  }
  return joined;
}

/**
 * The AI's answer as the document: covers with the take they show, pieces joined, and only the
 * spelling that keeps the word. One that changes it becomes a doubt: the AI may have understood
 * better than Whisper, but that is for the operator to say. A cover of a moment that is not in the
 * catalog is left without a take (`asset: "?"`) for `checkCameraPlan` to refuse.
 */
export function cameraPlanDoc(
  answer: CameraPlanAnswer,
  transcript: Transcript,
  catalog: CameraCatalog,
  meta: { assetId: string; request: string | null },
): CameraPlanDoc {
  const heard = new Map(transcript.phrases.flatMap((p) => p.words).map((w) => [w.id, w.word]));
  const same = (id: number, word: string) => letters(heard.get(id) ?? "") === letters(word);
  const kept = (id: number) => keptWord(answer, id);
  const spelling: CameraPlanAnswer["spelling"] = [];
  const doubts = [...answer.doubts];
  for (const item of answer.spelling) {
    // The AI sometimes counts one off: the word it wrote is the one next to it.
    const near = [item.id, item.id - 1, item.id + 1, item.id - 2, item.id + 2];
    const id = near.find((n) => same(n, item.word)) ?? item.id;
    const word = heard.get(id);
    if (word === undefined || !kept(id) || word === item.word) continue;
    if (!same(id, item.word)) {
      const meant = item.word.replace(/[.,;:]+$/, "");
      doubts.push(`Se oyó «${word}» y podría ser «${meant}».`);
    } else if (!spelling.some((s) => s.id === id)) spelling.push({ id, word: item.word });
  }
  const pieces = joinPieces(transcript, answer.pieces);
  return {
    idea: answer.idea,
    pieces,
    covers: answer.covers.map((cover) => {
      const moment = catalog.moments.find((m) => m.id === cover.moment);
      const latest = moment ? Math.max(moment.from, moment.to - MIN_MOMENT_SECONDS) : 0;
      return {
        ...cover,
        from: moment ? Math.min(Math.max(cover.from, moment.from), latest) : cover.from,
        asset: moment?.clip ?? "?",
        focus: moment?.focus ?? "center",
        shows: moment?.shows ?? "",
      };
    }),
    spelling,
    strong: [...strongWords({ pieces, strong: answer.strong }, transcript)],
    removed: answer.removed,
    doubts,
    ...meta,
  };
}

const coverName = (cover: { first: number; last: number }, index: number) =>
  `Toma ${index + 1} (palabras ${cover.first} a ${cover.last})`;

/** What is wrong with a cut. `cover`: only that take is; without it the cut is still good. */
export type CameraPlanProblem = { message: string; cover: number | null };

/**
 * Whether the talk itself can be cut (empty = good): every piece exists inside one phrase, in the
 * order it was said and without repeating a word. A cut saved by hand has to pass it.
 */
export function checkCameraPieces(
  plan: Pick<CameraCut, "pieces">,
  transcript: Transcript,
): CameraPlanProblem[] {
  const problems: CameraPlanProblem[] = [];
  const cut = (message: string) => problems.push({ message, cover: null });
  let before = -1;
  for (const [i, piece] of plan.pieces.entries()) {
    const name = `Pedazo ${i + 1} (palabras ${piece.first} a ${piece.last})`;
    const phrase = phraseOfWord(transcript, piece.first);
    if (piece.last < piece.first) cut(`${name}: está al revés.`);
    else if (!phrase || phrase !== phraseOfWord(transcript, piece.last)) {
      cut(`${name}: no está entero dentro de un solo tramo.`);
    } else if (piece.first <= before) {
      cut(`${name}: repite palabras o va antes que el anterior. Respetá el orden en que se dijo.`);
    }
    before = Math.max(before, piece.last);
  }
  return problems;
}

/**
 * What the code can see of a cut (empty = good), in Spanish and with numbers the AI understands:
 * the pieces (`checkCameraPieces`); it lasts between 10 and 90 s; every take is over words that
 * stayed and is seen long enough.
 */
export function checkCameraPlan(
  plan: CameraCut,
  transcript: Transcript,
  catalog: CameraCatalog,
): CameraPlanProblem[] {
  const problems = checkCameraPieces(plan, transcript);
  const cut = (message: string) => problems.push({ message, cover: null });
  // Without good pieces there is no timeline to measure the rest on.
  if (problems.length > 0) return problems;

  const pieces = cutPieces(transcript, plan.pieces);
  const seconds = cutSeconds(pieces);
  if (seconds < EDIT_MIN_SECONDS || seconds > EDIT_MAX_SECONDS) {
    cut(
      `El video dura ${Math.round(seconds)} s: tiene que durar entre ${EDIT_MIN_SECONDS} y ${EDIT_MAX_SECONDS}.`,
    );
  }

  const stays = (id: number) => keptWord(plan, id);
  let covered = -1;
  for (const [i, cover] of plan.covers.entries()) {
    let why: string | null = null;
    if (!catalog.moments.some((m) => m.id === cover.moment)) {
      why = `el momento «${cover.moment}» no está en el catálogo.`;
    } else if (!stays(cover.first) || !stays(cover.last)) {
      why = "va sobre palabras que no quedaron en el video.";
    } else if (cover.last < cover.first) why = "está al revés.";
    else if (cover.first <= covered) why = "se pisa con la anterior o no va en orden.";
    else covered = cover.last;
    if (why) problems.push({ message: `${coverName(cover, i)}: ${why}`, cover: i });
  }
  if (problems.some((p) => p.cover !== null)) return problems;

  for (const { index, frames } of cutCovers(plan, transcript, pieces, catalog.clips)) {
    const cover = plan.covers[index];
    if (!cover || frames >= MIN_COVER_SECONDS * EDIT_FPS) continue;
    problems.push({
      message: `${coverName(cover, index)}: se ve ${(frames / EDIT_FPS).toFixed(1)} s y no se llega a entender. Sumale palabras o sacala.`,
      cover: index,
    });
  }
  return problems;
}

/** The cut without the takes that have a problem, or null if the talk itself has one. */
export function withoutBadCovers(
  plan: CameraPlanDoc,
  problems: readonly CameraPlanProblem[],
): CameraPlanDoc | null {
  if (problems.some((p) => p.cover === null)) return null;
  const bad = new Set(problems.map((p) => p.cover));
  return { ...plan, covers: plan.covers.filter((_, i) => !bad.has(i)) };
}
