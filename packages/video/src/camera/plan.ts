// The cut of an on-camera video (ADR 0037, C2): what stays of the talk and which take goes over which
// words. The AI answers with word numbers of the transcript, never with text: it cannot put words in
// anybody's mouth. No I/O: asking and saving is the worker's.
import { EDIT_MAX_SECONDS, EDIT_MIN_SECONDS } from "@radev/core";
import { z } from "zod";
import { colorSchema, NATURAL_COLOR } from "../color";
import { EDIT_FPS } from "../edits/framing";
import { editPlanSchema } from "../edits/plan";
import type { Transcript } from "../transcript";
import { beforeAfterSchema } from "./before-after-doc";
import {
  cutCovers,
  cutFrames,
  cutPieces,
  cutSeconds,
  MIN_COVER_SECONDS,
  phraseOfWord,
  wordFrame,
} from "./cut";
import {
  CAMERA_EFFECTS_MAX,
  type CameraEffectKind,
  cameraEffectSchema,
  placeEffects,
} from "./effects";
import {
  CAMERA_GRAPHICS_MAX,
  cameraGraphicSchema,
  graphicBriefSchema,
  graphicSpan,
} from "./graphics";
import { CAMERA_LABELS_MAX, cameraLabelSchema, labelSpan } from "./labels";
import { letters } from "./letters";
import { cameraLookAnswerSchema, cameraLookSchema } from "./look";
import { markBoxSchema } from "./mark";
import { cameraMotionSchema } from "./motion";
import { cameraMovementChoiceSchema } from "./movements";
import { CAMERA_MOVES_MAX, cameraMoveSchema, ROOMY_ZOOM } from "./moves";
import { musicTrackSchema } from "./music";
import { numbersIn } from "./numbers";
import {
  type CameraDemo,
  cameraPanelSchema,
  checkPanel,
  demoSchema,
  PANEL_ASKS_MAX,
  PANEL_DEMOS_MAX,
  type PanelAsk,
  panelAnswerSchema,
  panelAskSchema,
  panelOnItsWords,
} from "./panel";
import { type CameraCardPhoto, cardPhotoSchema, focusSchema } from "./photo";
import { soundKitSchema } from "./sound";
import { cameraStyleSchema } from "./style";
import { cameraTransitionChoiceSchema } from "./transitions";
import { cameraTypeSchema } from "./type";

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

/**
 * The photo of a card: the middle of a moment of the catalog (a photo is the photo), or null if
 * the moment is not there.
 */
export function cardPhoto(catalog: CameraCatalog, momentId: string | null): CameraCardPhoto | null {
  const moment = catalog.moments.find((m) => m.id === momentId);
  if (!moment) return null;
  return {
    moment: moment.id,
    asset: moment.clip,
    second: (moment.from + moment.to) / 2,
    focus: moment.focus,
    shows: moment.shows,
  };
}

/**
 * The catalog with a file uploaded from the editor, as what it was uploaded for: nobody has to look
 * at it to know. The same catalog if it was there.
 */
export function addToCatalog(
  before: CameraCatalog | null,
  clip: CameraClip,
  shows: string,
): CameraCatalog {
  const catalog = before ?? { clips: [], moments: [] };
  if (catalog.clips.some((c) => c.assetId === clip.assetId)) return catalog;
  return mergeCatalog(catalog, [...catalog.clips, clip], {
    moments: [
      {
        clip: clip.ref,
        from: 0,
        to: clip.seconds ?? 0,
        shows: shows.slice(0, 200),
        goesWith: [],
        steady: true,
        focus: "center",
      },
    ],
  });
}

/** The takes nobody looked at yet. */
export const uncataloguedClips = (
  before: CameraCatalog | null,
  clips: readonly CameraClip[],
): CameraClip[] => clips.filter((c) => !before?.clips.some((b) => b.assetId === c.assetId));

const wordRange = { first: z.number().int().min(0), last: z.number().int().min(0) };

const pieceSchema = z.object({ ...wordRange, why: z.string().max(240) });

/** The last word a text stays for (ADR 0053, D3); none: the usual time. */
const untilSchema = z.number().int().min(0).nullable().optional();

/** The most a text over the video can have: the big text at the start and the end card's phrase. */
export const CAMERA_TEXT_MAX = 80;
/** The most a sign can have. */
export const CAMERA_SIGN_MAX = 40;
/** A sign over the video when the talk counts things: «2. Las costuras». */
const signSchema = z.object({
  /** The word where it shows up. */
  at: z.number().int().min(0),
  text: z.string().trim().min(1).max(CAMERA_SIGN_MAX),
  until: untilSchema,
});
export type CameraSign = z.infer<typeof signSchema>;

/** How long the big text at the start and a sign last, in seconds (as in C0). */
export const CAMERA_HOOK_SECONDS = 2.4;
export const CAMERA_SIGN_SECONDS = 2.3;

/** A big word has up to three words (C7), and there are up to six in a video. */
export const CAMERA_BIG_MAX = 24;
export const CAMERA_BIG_WORDS = 3;
export const CAMERA_BIGS_MAX = 6;
/** A big word behind the person (C7): what is said there, huge, over the head. */
const bigSchema = z.object({
  /** The word where it starts being said. */
  at: z.number().int().min(0),
  text: z.string().trim().min(1).max(CAMERA_BIG_MAX),
  until: untilSchema,
});
export type CameraBig = z.infer<typeof bigSchema>;

/** The most a step can have: one or two words. */
export const CAMERA_STEP_MAX = 20;
/** A list of steps has between 3 and 6 (C6a). */
export const CAMERA_STEPS_MIN = 3;
export const CAMERA_STEPS_MAX = 6;
/**
 * A step of a list ticked as it is named (C6a): the parts or actions of something, named one after
 * the other without counting them («la masa, el horno, la salsa»).
 */
const stepSchema = z.object({
  /** The word that names it. */
  at: z.number().int().min(0),
  text: z.string().trim().min(1).max(CAMERA_STEP_MAX),
});
export type CameraStep = z.infer<typeof stepSchema>;

/** The most a card of the comparison can say. */
export const CAMERA_CARD_MAX = 20;
/** A card of the comparison as the AI answers it: the word, what it says and the moment it shows. */
const answerCardSchema = z.object({
  /** The word where the thing is named. */
  at: z.number().int().min(0),
  text: z.string().trim().min(1).max(CAMERA_CARD_MAX),
  /** The moment of the catalog where it is seen; null: no photo. */
  moment: z.string().max(16).nullable(),
});
const cardSchema = z.object({
  at: z.number().int().min(0),
  /** Empty: only the photo. */
  text: z.string().max(CAMERA_CARD_MAX),
  photo: cardPhotoSchema.nullable(),
});
export type CameraCard = z.infer<typeof cardSchema>;
/** Two things side by side (C6b); `versus`: the word that says they are different, or null. */
const compareSchema = z.object({
  a: cardSchema,
  b: cardSchema,
  versus: z.number().int().min(0).nullable(),
});
export type CameraCompare = z.infer<typeof compareSchema>;

/** The most the AI can say of what it circles. */
export const CAMERA_MARK_MAX = 60;
/** A circle drawn by hand over something seen in the take over a word (C6c). */
const markSchema = z.object({
  at: z.number().int().min(0),
  /** What is circled, for the operator and to find it in the take. */
  what: z.string().trim().min(1).max(CAMERA_MARK_MAX),
  /** Where it is in the take; null: not found yet, and it is not drawn. */
  box: markBoxSchema.nullable(),
});
export type CameraMark = z.infer<typeof markSchema>;
const spellingSchema = z.object({ id: z.number().int().min(0), word: z.string().min(1).max(40) });

/** The most orders said in a recording that the cut keeps track of. */
export const CAMERA_ORDERS_MAX = 12;
/**
 * Something the person tells the editor while recording (ADR 0053, D1): «poné una frase acá», «me
 * quedo callado para ver si respeta los cortes». The words go out of the video unless they are also
 * for the audience (`keep`); the operator sees what was done and what not.
 */
const orderSchema = z.object({
  ...wordRange,
  /** What was asked, in a few words, for the operator. */
  asked: z.string().trim().min(1).max(160),
  /** The words are also for the audience: they stay in the video. */
  keep: z.boolean(),
  done: z.boolean(),
  /** How it was done, or why not (what the editor cannot do yet). */
  how: z.string().trim().max(240),
});
export type CameraOrder = z.infer<typeof orderSchema>;

/**
 * The footage's color the AI chooses when an order or a guide asks for it (ADR 0053, D1): the four
 * basic controls of ADR 0043; the rest stay as filmed.
 */
const colorAnswerSchema = z.object({
  temperature: z.number().int().min(-60).max(60),
  saturation: z.number().int().min(-60).max(60),
  contrast: z.number().int().min(-60).max(60),
  brightness: z.number().int().min(-60).max(60),
  light: z.number().int().min(-60).max(60),
});

/** How many texts to choose the start from. */
export const OPENINGS_MAX = 3;
const openingSchema = z.object({
  text: z.string().trim().min(1).max(CAMERA_TEXT_MAX),
  /** What it plays on, for the operator. */
  why: z.string().trim().max(120),
});
export type CameraOpening = z.infer<typeof openingSchema>;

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
        /** Split screen (C8): the take above and the person below, still in sight; else, over all. */
        split: z.boolean().optional(),
        why: z.string().max(240),
      }),
    )
    .max(40),
  /** Accents, capitals and punctuation of the words that need them. */
  spelling: z.array(spellingSchema).max(400),
  /** The word with most weight of a phrase, at most one per phrase: bigger in the captions (C3). */
  strong: z.array(z.number().int().min(0)).max(40),
  /** The big text at the start, from what is said (C4b); empty: none. */
  hook: z.string().trim().max(CAMERA_TEXT_MAX),
  /** Other texts it could start with, from another side, for the operator to choose (ADR 0054). */
  openings: z.array(openingSchema).max(OPENINGS_MAX - 1),
  /** The last word the text at the start stays for; null: the usual time. */
  hookUntil: untilSchema,
  /** The free texts (ADR 0053, D3): what the person asks for or points at; empty: none. */
  labels: z.array(cameraLabelSchema).max(CAMERA_LABELS_MAX),
  /** The moments that need a graphic (ADR 0053, D5); another request draws them. Empty: none. */
  graphics: z.array(graphicBriefSchema).max(CAMERA_GRAPHICS_MAX),
  /** The panel that explains (ADR 0054); null: the person fills the frame all along. */
  panel: panelAnswerSchema.nullable(),
  /** What is said, done on the picture (ADR 0054); empty: nothing. */
  demos: z.array(demoSchema).max(PANEL_DEMOS_MAX),
  /** One sign for each thing counted, if the talk counts things. */
  signs: z.array(signSchema).max(10),
  /** The big words behind the person (C7); empty: none. */
  big: z.array(bigSchema).max(CAMERA_BIGS_MAX),
  /** The steps ticked as they are named (C6a); empty: none. */
  steps: z.array(stepSchema).max(CAMERA_STEPS_MAX),
  /** Two things side by side, each with a photo (C6b); null: none. */
  compare: z
    .object({
      a: answerCardSchema,
      b: answerCardSchema,
      versus: z.number().int().min(0).nullable(),
    })
    .nullable(),
  /** A circle by hand over something seen in the take over a word (C6c); null: none. */
  mark: markSchema.omit({ box: true }).nullable(),
  /** The word where the logo comes in beside the face (C9), only in the sober style; null: none. */
  logoAt: z.number().int().min(0).nullable(),
  /** The phrase that stays with the brand's logo at the end; empty: no end card. */
  closing: z.string().trim().max(CAMERA_TEXT_MAX),
  /**
   * The music (C4c): the word where the rhythm comes in, and the words that hit harder without
   * music (null: none).
   */
  music: z.object({
    beatAt: z.number().int().min(0),
    silence: z.object(wordRange).nullable(),
  }),
  /** The look, only in a video's first cut (ADR 0052); null: it already has one. */
  look: cameraLookAnswerSchema.nullable(),
  /**
   * The camera, moment by moment (ADR 0053, D3); empty: still all along. null: only in a change to a
   * cut from before that has none, to leave it as it was.
   */
  camera: z.array(cameraMoveSchema).max(CAMERA_MOVES_MAX).nullable(),
  /** The transitions and the hits, one by one (ADR 0053, D3); empty: plain cuts. null: as above. */
  effects: z.array(cameraEffectSchema).max(CAMERA_EFFECTS_MAX).nullable(),
  /** What the person told the editor while recording (ADR 0053, D1); empty: nothing. */
  orders: z.array(orderSchema).max(CAMERA_ORDERS_MAX),
  /** The footage's color, only if an order or a guide asks for it; null: as filmed. */
  color: colorAnswerSchema.nullable(),
  /** What is missing to show what is said (ADR 0054); empty: nothing. */
  asks: z.array(panelAskSchema).max(PANEL_ASKS_MAX),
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
  /** The texts over the video (C4b); cuts made before have none. null: the operator took it out. */
  hook: z.string().trim().min(1).max(CAMERA_TEXT_MAX).nullable().optional(),
  /** The texts to choose the start from, the AI's own first; cuts made before have none. */
  openings: z.array(openingSchema).optional(),
  signs: z.array(signSchema).optional(),
  hookUntil: untilSchema,
  /** The free texts (ADR 0053, D3); cuts made before have none. */
  labels: z.array(cameraLabelSchema).max(CAMERA_LABELS_MAX).optional(),
  /** The graphics (ADR 0053, D5); cuts made before have none. */
  graphics: z.array(cameraGraphicSchema).max(CAMERA_GRAPHICS_MAX).optional(),
  /** The panel that explains (ADR 0054); cuts made before have none. null: none. */
  panel: cameraPanelSchema.nullable().optional(),
  /** What is said, done on the picture (ADR 0054); cuts made before have none. */
  demos: z.array(demoSchema).max(PANEL_DEMOS_MAX).optional(),
  /** The phrase at the end goes over the person (ADR 0054); cuts made before: on its own card. */
  closingOver: z.boolean().optional(),
  /** The big words behind the person (C7); cuts made before have none. */
  big: z.array(bigSchema).max(CAMERA_BIGS_MAX).optional(),
  /** The text at the start goes like the big words, behind; cuts made before: in front. */
  hookBehind: z.boolean().optional(),
  /** How it looks (C9), chosen by the operator; without it, the lively one. */
  style: cameraStyleSchema.optional(),
  /** The types of its texts (ADR 0047); cuts made before have none: the brand's. */
  type: cameraTypeSchema.optional(),
  /** How its texts come in (ADR 0048); none: word by word, as always. */
  motion: cameraMotionSchema.optional(),
  /** What happens on some of its cuts (ADR 0052); none: plain cuts, as always. */
  transition: cameraTransitionChoiceSchema.optional(),
  /** How the camera keeps moving (ADR 0052); none: only its slow drift, as always. */
  movement: cameraMovementChoiceSchema.optional(),
  /** The camera decided by the AI (ADR 0053, D3); cuts made before have none: the code's rules. */
  camera: z.array(cameraMoveSchema).max(CAMERA_MOVES_MAX).optional(),
  /** The effects decided by the AI (ADR 0053, D3); cuts made before have none: the code's rules. */
  effects: z.array(cameraEffectSchema).max(CAMERA_EFFECTS_MAX).optional(),
  /** The look it started with and why (ADR 0052); what it has now is in each field. */
  look: cameraLookSchema.optional(),
  /** Where the logo comes in beside the face, in the sober style; cuts made before have none. */
  logoAt: z.number().int().min(0).nullable().optional(),
  /** The steps (C6a); cuts made before have none. */
  steps: z.array(stepSchema).max(CAMERA_STEPS_MAX).optional(),
  /** The comparison (C6b); cuts made before have none. null: none. */
  compare: compareSchema.nullable().optional(),
  /** The circle (C6c); cuts made before have none. null: none. */
  mark: markSchema.nullable().optional(),
  /** The footage's color (K1), chosen by the operator; none: as it was filmed. */
  color: colorSchema.optional(),
  closing: z.string().trim().min(1).max(CAMERA_TEXT_MAX).nullable().optional(),
  /** The brand's phrase this video started with (ADR 0046); none: the brand had none. */
  brandClosing: z.string().trim().min(1).max(CAMERA_TEXT_MAX).optional(),
  /** What the AI proposed instead of the brand's phrase, to go back to it; null: nothing. */
  aiClosing: z.string().trim().min(1).max(CAMERA_TEXT_MAX).nullable().optional(),
  /** The sound (C4c); cuts made before have none: `cameraSoundOf` gives the default. */
  sound: z
    .object({
      /** The word where the rhythm comes in; null: the default (`cameraBeatWord`). */
      beatAt: z.number().int().min(0).nullable(),
      silence: z.object(wordRange).nullable(),
      /** The music made by code, or the uploaded one; off: none. */
      music: z.boolean(),
      /** How loud the music is when nobody talks, from 0 to 1. */
      volume: z.number().min(0).max(1),
      effects: z.boolean(),
      /** Which set of effects (ADR 0050); cuts made before have none: the classic one. */
      kit: soundKitSchema.optional(),
      /** Which music of the code's (ADR 0052); cuts made before have none: the hip hop. */
      track: musicTrackSchema.optional(),
      /** The takes' own sound, low, under the voice. */
      takes: z.boolean(),
    })
    .optional(),
  /** Where the face is in the recording (0 to 1), marked by the operator; without it, `DEFAULT_FACE`. */
  face: z.object({ x: z.number().min(0).max(1), y: z.number().min(0).max(1) }).optional(),
  /** The captions as the operator left them; without them, the default (`cameraCaptionsOf`). */
  captions: editPlanSchema.shape.captions,
  removed: z.array(z.string()),
  doubts: z.array(z.string()),
  /** What the AI asked to be shown and is still missing; cuts made before have none. */
  asks: z.array(panelAskSchema).optional(),
  /** What the person told the editor while recording (ADR 0053, D1); cuts made before have none. */
  orders: z.array(orderSchema).optional(),
  /** The faces marked in the other recordings, by `edit_assets.id` (C10); `face` is the first's. */
  faces: z
    .record(z.string(), z.object({ x: z.number().min(0).max(1), y: z.number().min(0).max(1) }))
    .optional(),
  /** The recording whose words the numbers are (`edit_assets.id`): another one voids the cut. */
  assetId: z.string().min(1),
  /** All of them, in order, if there are several (C10); `assetId` is the first. */
  recordings: z.array(z.string().min(1)).min(2).optional(),
  /** What the operator asked for, if this cut comes from a note. */
  request: z.string().nullable(),
  /** The «antes y después» made with the export; none or null: only the video. */
  beforeAfter: beforeAfterSchema.nullable().optional(),
});
export type CameraPlanDoc = z.infer<typeof cameraPlanDocSchema>;
export type CameraCut = Pick<CameraPlanDoc, "pieces" | "covers">;

/** The sound of a cut nobody touched: music, effects and the takes' own sound. */
export const DEFAULT_CAMERA_SOUND = {
  beatAt: null,
  silence: null,
  music: true,
  volume: 0.5,
  effects: true,
  takes: true,
} as const satisfies NonNullable<CameraPlanDoc["sound"]>;

/** A silence over words that stayed, in order; else none. */
export function keptSilence(
  plan: Pick<CameraPlanDoc, "pieces">,
  silence: { first: number; last: number } | null,
): { first: number; last: number } | null {
  if (!silence || silence.last < silence.first) return null;
  return keptWord(plan, silence.first) && keptWord(plan, silence.last) ? silence : null;
}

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

/** The starts to choose from: the AI's own first, then the others that are different and good. */
function openingsOf(
  answer: Pick<CameraPlanAnswer, "hook" | "openings">,
  pieces: CameraPlanDoc["pieces"],
  transcript: Transcript,
): CameraOpening[] {
  if (!answer.hook) return [];
  const same = (text: string) => text.split(/\s+/).map(letters).join(" ");
  const seen = new Set([same(answer.hook)]);
  const others = answer.openings.filter(({ text }) => {
    if (seen.has(same(text))) return false;
    seen.add(same(text));
    return checkCameraTexts({ pieces, covers: [], hook: text }, transcript).length === 0;
  });
  return others.length > 0 ? [{ text: answer.hook, why: "" }, ...others] : [];
}

/** At the end there is the phrase over the person: no picture asked for there, in frames. */
const ASK_BEFORE_END = 4.5 * EDIT_FPS;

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
  meta: { assetId: string; recordings?: string[]; request: string | null },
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
  const placed = cutPieces(transcript, pieces);
  return {
    idea: answer.idea,
    pieces,
    covers: answer.covers.map((cover) => {
      const moment = catalog.moments.find((m) => m.id === cover.moment);
      const latest = moment ? Math.max(moment.from, moment.to - MIN_MOMENT_SECONDS) : 0;
      return {
        ...cover,
        // What is circled is on the whole take.
        ...(answer.mark && answer.mark.at >= cover.first && answer.mark.at <= cover.last
          ? { split: false }
          : {}),
        from: moment ? Math.min(Math.max(cover.from, moment.from), latest) : cover.from,
        asset: moment?.clip ?? "?",
        focus: moment?.focus ?? "center",
        shows: moment?.shows ?? "",
      };
    }),
    spelling,
    strong: [...strongWords({ pieces, strong: answer.strong }, transcript)],
    hook: answer.hook || null,
    openings: openingsOf(answer, pieces, transcript),
    hookBehind: true,
    ...(answer.hookUntil != null ? { hookUntil: answer.hookUntil } : {}),
    labels: [...answer.labels].sort((a, b) => a.at - b.at),
    graphics: answer.graphics
      .map((graphic) => ({ ...graphic, design: null }))
      .sort((a, b) => a.at - b.at),
    panel: answer.panel?.scenes.length
      ? panelOnItsWords(
          {
            scenes: answer.panel.scenes.map(({ items, ...scene }) => ({
              ...scene,
              items: items.map(({ moment, ...item }) => ({
                ...item,
                photo: cardPhoto(catalog, moment),
              })),
            })),
            chapters: answer.panel.chapters.filter((c) => kept(c.at)).sort((a, b) => a.at - b.at),
          },
          transcript,
          placed,
        )
      : null,
    closingOver: true,
    demos: answer.demos
      .filter((d: CameraDemo) => kept(d.at) && kept(d.until) && d.until >= d.at)
      .sort((a, b) => a.at - b.at),
    asks: answer.asks
      .filter((a: PanelAsk) => kept(a.at) && kept(a.until) && a.until >= a.at)
      .filter((a: PanelAsk) => {
        const from = wordFrame(transcript, placed, a.at, "start");
        return from !== null && from < cutFrames(placed) - ASK_BEFORE_END;
      })
      .sort((a, b) => a.at - b.at),
    signs: [...answer.signs].sort((a, b) => a.at - b.at),
    big: [...answer.big].sort((a, b) => a.at - b.at),
    steps: [...answer.steps].sort((a, b) => a.at - b.at),
    compare: answer.compare
      ? {
          a: { ...answer.compare.a, photo: cardPhoto(catalog, answer.compare.a.moment) },
          b: { ...answer.compare.b, photo: cardPhoto(catalog, answer.compare.b.moment) },
          versus: answer.compare.versus,
        }
      : null,
    mark: answer.mark ? { ...answer.mark, box: null } : null,
    logoAt: answer.logoAt !== null && kept(answer.logoAt) ? answer.logoAt : null,
    closing: answer.closing || null,
    sound: {
      ...DEFAULT_CAMERA_SOUND,
      beatAt: keptWord({ pieces }, answer.music.beatAt) ? answer.music.beatAt : null,
      silence: keptSilence({ pieces }, answer.music.silence),
    },
    ...(answer.camera ? { camera: [...answer.camera].sort((a, b) => a.at - b.at) } : {}),
    ...(answer.effects ? { effects: [...answer.effects].sort((a, b) => a.at - b.at) } : {}),
    removed: answer.removed,
    doubts,
    orders: [...answer.orders].sort((a, b) => a.first - b.first),
    // Asked for in the recording or by a guide (D1); the worker decides whether it wins.
    ...(answer.color ? { color: { ...NATURAL_COLOR, ...answer.color } } : {}),
    ...meta,
  };
}

/**
 * The orders' problems (ADR 0053, D1; empty = good): each one over words that exist, without
 * stepping on another, and out of the video unless it is also for the audience.
 */
export function checkCameraOrders(
  plan: Pick<CameraPlanDoc, "pieces" | "orders">,
  transcript: Transcript,
): CameraPlanProblem[] {
  const problems: CameraPlanProblem[] = [];
  const words = new Set(transcript.phrases.flatMap((p) => p.words.map((w) => w.id)));
  let before = -1;
  for (const [i, order] of (plan.orders ?? []).entries()) {
    const name = `Orden ${i + 1} («${order.asked}», palabras ${order.first} a ${order.last})`;
    let why: string | null = null;
    if (order.last < order.first) why = "está al revés.";
    else if (!words.has(order.first) || !words.has(order.last))
      why = "va sobre palabras que no existen.";
    else if (order.first <= before) why = "se pisa con la anterior o no va en orden.";
    else if (!order.keep) {
      const stays = [];
      for (let id = order.first; id <= order.last; id++) if (keptWord(plan, id)) stays.push(id);
      if (stays.length > 0) {
        why = `sus palabras ${stays.join(", ")} quedaron en el video: una orden al editor sale, salvo que también sea para el público (\`keep: true\`).`;
      }
    }
    before = Math.max(before, order.last);
    if (why) problems.push({ message: `${name}: ${why}`, cover: null, order: i });
  }
  return problems;
}

/** How long a big word stays (C7): until it is said and a bit more, between these (seconds). */
const CAMERA_BIG_SECONDS = { after: 0.5, least: 1.2, most: 2 } as const;

/** How long a text stays when its last word was chosen, in frames; null: it was not. */
function chosenFrames(
  transcript: Transcript,
  pieces: ReturnType<typeof cutPieces>,
  until: number | null | undefined,
  from: number,
  most: number,
): number | null {
  const last = until == null ? null : wordFrame(transcript, pieces, until, "end");
  if (last === null || last <= from) return null;
  return Math.round(Math.min(most, Math.max(0.8, (last - from) / EDIT_FPS + 0.3)) * EDIT_FPS);
}

/** How long the text at the start stays, in frames. */
export const hookFrames = (
  plan: Pick<CameraPlanDoc, "hookUntil">,
  transcript: Transcript,
  pieces: ReturnType<typeof cutPieces>,
): number =>
  chosenFrames(transcript, pieces, plan.hookUntil, 0, 4) ??
  Math.round(CAMERA_HOOK_SECONDS * EDIT_FPS);

/** How long a sign stays, in frames. */
export const signFrames = (
  sign: Pick<CameraSign, "until">,
  from: number,
  transcript: Transcript,
  pieces: ReturnType<typeof cutPieces>,
): number =>
  chosenFrames(transcript, pieces, sign.until, from, 6) ??
  Math.round(CAMERA_SIGN_SECONDS * EDIT_FPS);

/** The frame a big word is there until, if nothing else takes it out before. */
export function bigUntil(
  transcript: Transcript,
  pieces: ReturnType<typeof cutPieces>,
  big: Pick<CameraBig, "at" | "text" | "until">,
  from: number,
): number {
  const chosen = chosenFrames(transcript, pieces, big.until, from, 4);
  if (chosen !== null) return from + chosen;
  const { after, least, most } = CAMERA_BIG_SECONDS;
  const last = big.at + big.text.trim().split(/\s+/).length - 1;
  const said = wordFrame(transcript, pieces, last, "end") ?? from;
  const long = Math.max(Math.round(least * EDIT_FPS), said - from + Math.round(after * EDIT_FPS));
  // Once said, it does not go on over the next piece: it would look like a mistake.
  const next = pieces.find((p) => p.from >= said && p.from > from)?.from;
  return Math.min(from + Math.min(Math.round(most * EDIT_FPS), long), next ?? Infinity);
}

/** Where the big texts are behind the person, at the longest. */
function bigSpans(
  plan: Pick<CameraPlanDoc, "big" | "hook" | "hookBehind" | "hookUntil">,
  transcript: Transcript,
  pieces: ReturnType<typeof cutPieces>,
): { from: number; frames: number; text: string }[] {
  const spans = (plan.big ?? []).flatMap((big) => {
    const from = wordFrame(transcript, pieces, big.at, "start");
    return from === null
      ? []
      : [{ from, frames: bigUntil(transcript, pieces, big, from) - from, text: big.text }];
  });
  const hook = plan.hookBehind ? plan.hook : null;
  return hook
    ? [{ from: 0, frames: hookFrames(plan, transcript, pieces), text: hook }, ...spans]
    : spans;
}

/**
 * The graphics' problems (ADR 0053, D5; empty = good): on words that stayed, with time to be
 * understood, and alone: nothing else big is on screen, and the person is seen.
 */
export function checkCameraGraphics(
  plan: Pick<
    CameraPlanDoc,
    | "pieces"
    | "graphics"
    | "covers"
    | "hook"
    | "hookUntil"
    | "hookBehind"
    | "big"
    | "signs"
    | "steps"
    | "compare"
  >,
  transcript: Transcript,
): CameraPlanProblem[] {
  const graphics = plan.graphics ?? [];
  if (graphics.length === 0 || checkCameraPieces(plan, transcript).length > 0) return [];
  const pieces = cutPieces(transcript, plan.pieces);
  type Span = { from: number; frames: number };
  const wordSpan = (first: number, last: number, extra = 0): Span | null => {
    const from = wordFrame(transcript, pieces, first, "start");
    const to = wordFrame(transcript, pieces, last, "end");
    return from === null || to === null ? null : { from, frames: to - from + extra };
  };
  const steps = plan.steps ?? [];
  const compare = plan.compare ? compareSpan(plan.compare) : null;
  const others: { what: string; span: Span | null }[] = [
    {
      what: "el texto del comienzo",
      span: plan.hook ? { from: 0, frames: hookFrames(plan, transcript, pieces) } : null,
    },
    ...bigSpans(plan, transcript, pieces).map((span) => ({ what: `«${span.text}»`, span })),
    ...(plan.signs ?? []).map((sign) => {
      const from = wordFrame(transcript, pieces, sign.at, "start");
      const span =
        from === null ? null : { from, frames: signFrames(sign, from, transcript, pieces) };
      return { what: `el cartel «${sign.text}»`, span };
    }),
    {
      what: "los pasos",
      span: steps[0] ? wordSpan(steps[0].at, steps.at(-1)?.at ?? 0, 2 * EDIT_FPS) : null,
    },
    { what: "la comparación", span: compare && wordSpan(compare.first, compare.last, EDIT_FPS) },
    ...plan.covers.map((c) => ({ what: "una toma", span: wordSpan(c.first, c.last) })),
  ];
  return graphics.flatMap((graphic, i) => {
    const { at, until } = graphic;
    const span = graphicSpan(graphic, transcript, pieces);
    const meets = (s: Span | null) =>
      s && span && s.from < span.from + span.frames && s.from + s.frames > span.from;
    const seconds = (wordSpan(at, until)?.frames ?? 0) / EDIT_FPS;
    const before = graphics.slice(0, i).some((g) => meets(graphicSpan(g, transcript, pieces)));
    const over = others.find((o) => meets(o.span));
    const why =
      !keptWord(plan, at) || !keptWord(plan, until) || until < at
        ? "`at` y `until` tienen que ser palabras que quedan, `until` después de `at`."
        : seconds < 2 || seconds > 13
          ? `dura ${seconds.toFixed(1)} s: tiene que durar entre 2 y 13 para entenderse.`
          : before
            ? "se pisa con el gráfico anterior."
            : over
              ? `se pisa con ${over.what}: mientras hay un gráfico no va nada más. Sacá eso o mové el gráfico.`
              : null;
    return why
      ? [{ message: `Gráfico ${i + 1} (palabra ${at}): ${why}`, cover: null, graphic: i }]
      : [];
  });
}

/**
 * The free texts' problems (ADR 0053, D3; empty = good): on words that stayed, not over the lists,
 * no more than three at once, and saying only what was said or what the client wrote (`given`: the
 * request, the facts, the note). The place is not checked: the composition finds room.
 */
export function checkCameraLabels(
  plan: Pick<CameraPlanDoc, "pieces" | "labels" | "steps" | "compare">,
  transcript: Transcript,
  given: string,
): CameraPlanProblem[] {
  const labels = plan.labels ?? [];
  if (labels.length === 0 || checkCameraPieces(plan, transcript).length > 0) return [];
  const pieces = cutPieces(transcript, plan.pieces);
  const spoken = transcript.phrases.flatMap((p) => p.words.map((w) => w.word));
  const known = new Set([...spoken, ...given.split(/[\s/]+/)].map(letters));
  const numbers = new Set([
    ...spoken.flatMap((w) => [...numbersIn(w, true)]),
    ...numbersIn(given, true),
  ]);
  const steps = plan.steps ?? [];
  const lists = [
    steps[0] ? { first: steps[0].at, last: steps.at(-1)?.at ?? 0 } : null,
    plan.compare ? compareSpan(plan.compare) : null,
  ];
  const spans = labels.map((label) => labelSpan(label, transcript, pieces));
  return labels.flatMap((label, i) => {
    const { at, until, text } = label;
    const span = spans[i];
    const strange = text.split(/\s+/).find((w) => letters(w).length > 3 && !known.has(letters(w)));
    const number = [...numbersIn(text, false)].find((n) => !numbers.has(n));
    const together = span
      ? spans.slice(0, i).filter((s) => s && s.from + s.frames > span.from).length
      : 0;
    const why = !keptWord(plan, at)
      ? "va sobre una palabra que no quedó en el video."
      : until !== null && (until < at || !keptWord(plan, until))
        ? "`until` tiene que ser una palabra que queda, desde `at` en adelante."
        : number !== undefined
          ? `dice ${number}, y ese número no se dice ni lo dio el cliente.`
          : strange
            ? `dice «${strange}», y eso no se dice ni lo escribió el cliente: usá sus palabras o sacalo.`
            : lists.some((l) => l && at <= l.last && (until ?? at) >= l.first)
              ? "se pisa con los pasos o la comparación."
              : together >= 3
                ? "ya hay tres textos en pantalla: que alguno se vaya antes."
                : null;
    return why
      ? [{ message: `El texto «${text}» (palabra ${at}): ${why}`, cover: null, label: i }]
      : [];
  });
}

/** The panel's problems (ADR 0054; empty = good). `given`: what the client wrote. */
export function checkCameraPanel(
  plan: Pick<CameraPlanDoc, "pieces" | "panel">,
  transcript: Transcript,
  given: string,
): CameraPlanProblem[] {
  if (!plan.panel || checkCameraPieces(plan, transcript).length > 0) return [];
  return checkPanel(plan.panel, transcript, cutPieces(transcript, plan.pieces), given).map((p) => ({
    ...p,
    cover: null,
  }));
}

/**
 * The cut without what cannot be seen with the panel down: it has the top of the frame and the
 * camera to itself, so what the AI put on the same words goes out instead of being sent back.
 */
export function clearUnderPanel<
  P extends Pick<
    CameraPlanDoc,
    | "panel"
    | "covers"
    | "signs"
    | "big"
    | "labels"
    | "effects"
    | "camera"
    | "graphics"
    | "steps"
    | "compare"
    | "logoAt"
  >,
>(plan: P, scenes: readonly { at: number; until: number }[] = plan.panel?.scenes ?? []): P {
  if (scenes.length === 0) return plan;
  const under = (first: number, last = first) =>
    scenes.some((s) => first <= s.until && last >= s.at);
  const away = <T extends { at: number }>(list: readonly T[] | undefined) =>
    list?.filter((i) => !under(i.at));
  const steps = plan.steps ?? [];
  const compare = plan.compare ? compareSpan(plan.compare) : null;
  const [signs, big, labels, effects, camera] = [
    away(plan.signs),
    away(plan.big),
    away(plan.labels),
    away(plan.effects),
    away(plan.camera),
  ];
  return {
    ...plan,
    covers: plan.covers.filter((c) => !under(c.first, c.last)),
    ...(signs ? { signs } : {}),
    ...(big ? { big } : {}),
    ...(labels ? { labels } : {}),
    ...(effects ? { effects } : {}),
    ...(camera ? { camera } : {}),
    ...(plan.graphics ? { graphics: plan.graphics.filter((g) => !under(g.at, g.until)) } : {}),
    ...(steps[0] && under(steps[0].at, steps.at(-1)?.at) ? { steps: [] } : {}),
    ...(compare && under(compare.first, compare.last) ? { compare: null } : {}),
    ...(plan.logoAt != null && under(plan.logoAt) ? { logoAt: null } : {}),
  };
}

/** One loose effect for each of these seconds: more than that, and none of them says anything. */
const SECONDS_PER_EFFECT = 12;

/** Too many effects in the AI's cut (ADR 0054): the ones past the count. The operator's are theirs. */
export function checkEffectsCount(
  plan: Pick<CameraPlanDoc, "pieces" | "effects">,
  transcript: Transcript,
): CameraPlanProblem[] {
  const seconds = cutSeconds(cutPieces(transcript, plan.pieces));
  const most = Math.max(2, Math.ceil(seconds / SECONDS_PER_EFFECT));
  return (plan.effects ?? []).slice(most).map((effect, i) => ({
    message: `Efecto ${most + i + 1} (${effect.kind}, palabra ${effect.at}): sobran efectos. En ${Math.round(seconds)} segundos van como mucho ${most}: dejá los que marcan un cambio de tema o el remate.`,
    cover: null,
    effect: most + i,
  }));
}

/** The effects' problems (ADR 0053, D3; empty = good): what would not be seen or would clash. */
export function checkCameraEffects(
  plan: Pick<
    CameraPlanDoc,
    "pieces" | "covers" | "effects" | "big" | "hook" | "hookBehind" | "hookUntil"
  >,
  transcript: Transcript,
  clips: Parameters<typeof cutCovers>[3],
): CameraPlanProblem[] {
  const effects = plan.effects ?? [];
  if (effects.length === 0 || checkCameraPieces(plan, transcript).length > 0) return [];
  const pieces = cutPieces(transcript, plan.pieces);
  const covers = cutCovers(plan, transcript, pieces, clips).flatMap((placed) => {
    const cover = plan.covers[placed.index];
    return cover && placed.frames > 0
      ? [{ ...placed, split: cover.split ?? false, first: cover.first, last: cover.last }]
      : [];
  });
  const still = bigSpans(plan, transcript, pieces);
  return placeEffects(effects, { transcript, pieces, covers, still }).problems.map((p) => ({
    message: `Efecto ${p.index + 1} (${effects[p.index]?.kind}, palabra ${effects[p.index]?.at}): ${p.why}`,
    cover: null,
    effect: p.index,
  }));
}

/** An effect put by hand: the video's transition if the picture changes there, else a punch. */
export function placeEffectOn(
  plan: CameraPlanDoc,
  transcript: Transcript,
  clips: Parameters<typeof cutCovers>[3],
  at: number,
): CameraPlanDoc {
  const main: CameraEffectKind =
    plan.transition && plan.transition !== "none" ? plan.transition : "sweep";
  const alone: CameraPlanDoc = { ...plan, effects: [{ at, kind: main, why: "" }] };
  const kind: CameraEffectKind =
    checkCameraEffects(alone, transcript, clips).length === 0 ? main : "punch";
  const others = (plan.effects ?? []).filter((e) => e.at !== at);
  if (!keptWord(plan, at) || others.length >= CAMERA_EFFECTS_MAX) return plan;
  return { ...plan, effects: [...others, { at, kind, why: "" }].sort((a, b) => a.at - b.at) };
}

/**
 * The camera's problems (ADR 0053, D3; empty = good): each decision on a word that stayed, one per
 * word, a slow one with time to arrive, and open while a big text is behind the person.
 */
export function checkCameraMoves(
  plan: Pick<CameraPlanDoc, "pieces" | "camera" | "big" | "hook" | "hookBehind" | "hookUntil">,
  transcript: Transcript,
): CameraPlanProblem[] {
  const moves = plan.camera ?? [];
  if (moves.length === 0 || checkCameraPieces(plan, transcript).length > 0) return [];
  const problems: CameraPlanProblem[] = [];
  const add = (camera: number, why: string) => {
    if (problems.some((p) => p.camera === camera)) return;
    const message = `Cámara ${camera + 1} (palabra ${moves[camera]?.at}): ${why}`;
    problems.push({ message, cover: null, camera });
  };
  const pieces = cutPieces(transcript, plan.pieces);
  const frameOf = (id: number) => wordFrame(transcript, pieces, id, "start");
  for (const [i, move] of moves.entries()) {
    const next = moves[i + 1];
    if (!keptWord(plan, move.at)) add(i, "va en una palabra que no quedó en el video.");
    else if (next?.at === move.at) add(i, "hay otra decisión en la misma palabra: dejá una.");
    else if (move.arrive === "slow" && move.until !== null) {
      if (move.until < move.at || !keptWord(plan, move.until)) {
        add(i, "`until` tiene que ser una palabra que queda, después de `at`.");
      } else if (next && move.until >= next.at) {
        add(i, "no termina de llegar antes de la decisión siguiente: acortá `until`.");
      }
    }
  }
  const spans = bigSpans(plan, transcript, pieces);
  for (const [i, move] of moves.entries()) {
    const at = frameOf(move.at);
    const next = moves[i + 1];
    const until = (next && frameOf(next.at)) ?? Number.POSITIVE_INFINITY;
    if (at === null || move.zoom <= ROOMY_ZOOM) continue;
    const over = spans.find((span) => at < span.from + span.frames && until > span.from);
    if (over) {
      add(
        i,
        `está cerca mientras se ve el texto gigante «${over.text}», que necesita aire arriba de la cabeza. Abrí con otra decisión en zoom 1 en la palabra del texto (o antes) y volvé a acercarte 2 segundos después.`,
      );
    }
  }
  return problems;
}

const coverName = (cover: { first: number; last: number }, index: number) =>
  `Toma ${index + 1} (palabras ${cover.first} a ${cover.last})`;

/**
 * What is wrong with a cut. `cover`, `sign`, `text` or `steps`: only that part is, and without it
 * the cut is still good; none of them: the talk itself.
 */
export type CameraPlanProblem = {
  message: string;
  cover: number | null;
  sign?: number;
  text?: "hook" | "closing";
  /** A big word. */
  big?: number;
  /** The list of steps, whole: half a list tells nothing. */
  steps?: true;
  /** The comparison, whole. */
  compare?: true;
  /** The circle. */
  mark?: true;
  /** A decision of the camera (D3). */
  camera?: number;
  /** A graphic (D5). */
  graphic?: number;
  /** A scene of the panel (ADR 0054). */
  scene?: number;
  /** A free text (D3). */
  label?: number;
  /** An effect (D3). */
  effect?: number;
  /** An order said in the recording (D1): without it, the operator only loses the note. */
  order?: number;
};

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

/**
 * What stops a cut from being exported (empty = it can be): the talk itself (its pieces, how long
 * it lasts). A take hardly seen does not: it is the operator's choice.
 */
export function cameraExportProblems(
  plan: CameraCut,
  transcript: Transcript,
  catalog: CameraCatalog,
): string[] {
  return checkCameraPlan(plan, transcript, catalog)
    .filter((p) => p.cover === null)
    .map((p) => p.message);
}

/** The cut without the takes, signs and texts that have a problem, or null if the talk has one. */
export function withoutBadParts(
  plan: CameraPlanDoc,
  problems: readonly CameraPlanProblem[],
): CameraPlanDoc | null {
  const part = (p: CameraPlanProblem) =>
    p.cover !== null ||
    p.sign !== undefined ||
    p.big !== undefined ||
    p.text ||
    p.steps ||
    p.compare ||
    p.mark ||
    p.camera !== undefined ||
    p.effect !== undefined ||
    p.label !== undefined ||
    p.graphic !== undefined ||
    p.scene !== undefined ||
    p.order !== undefined;
  if (problems.some((p) => !part(p))) return null;
  const covers = new Set(problems.map((p) => p.cover));
  const orders = new Set(problems.map((p) => p.order));
  const signs = new Set(problems.map((p) => p.sign));
  const big = new Set(problems.map((p) => p.big));
  const camera = new Set(problems.map((p) => p.camera));
  const effects = new Set(problems.map((p) => p.effect));
  const labels = new Set(problems.map((p) => p.label));
  const graphics = new Set(problems.map((p) => p.graphic));
  const texts = new Set(problems.map((p) => p.text));
  const scenes = new Set(problems.map((p) => p.scene));
  const panel = plan.panel && {
    ...plan.panel,
    scenes: plan.panel.scenes.filter((_, i) => !scenes.has(i)),
  };
  // An order whose text goes out was not done: the panel must not say it was (ADR 0053).
  const gone = [
    ...(plan.big ?? []).filter((_, i) => big.has(i)),
    ...(plan.signs ?? []).filter((_, i) => signs.has(i)),
    ...(plan.labels ?? []).filter((_, i) => labels.has(i)),
  ];
  const told = (order: NonNullable<CameraPlanDoc["orders"]>[number]) => {
    const lost = gone.find((text) => text.at >= order.first && text.at <= order.last);
    return lost && order.done
      ? {
          ...order,
          done: false,
          how: `No se pudo poner «${lost.text}» en ese momento. Pedilo de nuevo o agregalo en el editor.`,
        }
      : order;
  };
  return {
    ...plan,
    covers: plan.covers.filter((_, i) => !covers.has(i)),
    signs: plan.signs?.filter((_, i) => !signs.has(i)),
    big: plan.big?.filter((_, i) => !big.has(i)),
    ...(plan.camera ? { camera: plan.camera.filter((_, i) => !camera.has(i)) } : {}),
    ...(plan.effects ? { effects: plan.effects.filter((_, i) => !effects.has(i)) } : {}),
    ...(plan.labels ? { labels: plan.labels.filter((_, i) => !labels.has(i)) } : {}),
    ...(plan.graphics ? { graphics: plan.graphics.filter((_, i) => !graphics.has(i)) } : {}),
    ...(panel ? { panel: panel.scenes.length > 0 ? panel : null } : {}),
    steps: problems.some((p) => p.steps) ? [] : plan.steps,
    compare: problems.some((p) => p.compare) ? null : plan.compare,
    mark: problems.some((p) => p.mark) ? null : plan.mark,
    hook: texts.has("hook") ? null : plan.hook,
    ...(texts.has("hook") && plan.openings
      ? { openings: plan.openings.filter((o) => o.text !== plan.hook) }
      : {}),
    closing: texts.has("closing") ? null : plan.closing,
    ...(plan.orders ? { orders: plan.orders.filter((_, i) => !orders.has(i)).map(told) } : {}),
  };
}

/** Whether the video ends with the brand's phrase (ADR 0046) and not with its own. */
export const endsWithBrand = (plan: Pick<CameraPlanDoc, "closing" | "brandClosing">) =>
  plan.brandClosing !== undefined && plan.closing === plan.brandClosing;

/**
 * The end of a cut the AI has just made (ADR 0046). The first cut ends with the brand's phrase, if
 * it has a valid one; the next ones keep the phrase the video had, or leave the AI's if the
 * operator had changed it. `previous`: the cut before; undefined: there was none.
 */
export function withBrandClosing(
  plan: CameraPlanDoc,
  brand: unknown,
  previous: CameraPlanDoc | undefined,
): CameraPlanDoc {
  const parsed = cameraPlanDocSchema.shape.brandClosing.safeParse(
    previous ? previous.brandClosing : (brand ?? undefined),
  );
  if (!parsed.success || !parsed.data) return plan;
  return {
    ...plan,
    brandClosing: parsed.data,
    aiClosing: plan.closing ?? null,
    closing: !previous || endsWithBrand(previous) ? parsed.data : plan.closing,
  };
}

/** The number of a sign and what it says: «2. Las costuras» → 2 and «Las costuras». */
export function signParts(text: string): { number: string | null; label: string } {
  const match = /^(\d{1,2})[.:)]?\s+(.+)$/.exec(text.trim());
  return match?.[1] && match[2]
    ? { number: match[1], label: match[2] }
    : { number: null, label: text.trim() };
}

/** Words that leave a phrase hanging at its end: they announce something that does not come. */
const HANGING_END = new Set(
  "a al ante con de del desde el en entre es hacia hasta la las lo los mi me o para pero por porque que se si sin sobre su sus te tu un una unas unos y".split(
    " ",
  ),
);
/** And at its start: they go on from something that is not there («QUE SEA un poco creativo»). */
const HANGING_START = new Set("al del e o ni pero porque pues que sea y".split(" "));

/** What makes a text a piece of a sentence and not an idea, or null (ADR 0053). */
function hanging(text: string, end = true): string | null {
  const words = text.split(/\s+/).filter((w) => letters(w) !== "");
  // «¿Qué…?», with its accent, does start an idea.
  const [first, last] = [words[0] ?? "", words.at(-1) ?? ""];
  if (HANGING_START.has(letters(first)) && !/[áéíóú]/i.test(first)) return `empieza con «${first}»`;
  if (end && HANGING_END.has(letters(last)) && !/[áéíóú]/i.test(last))
    return `termina en «${last}»`;
  return null;
}

/**
 * What is wrong with the texts the AI wrote over the video (empty = good): a sign over a word that
 * did not stay or out of order, and a number that was not said (the AI never invents numbers). A
 * text that fails is dropped, the rest of the cut is still good. The operator's own texts are not
 * checked: they are theirs.
 */
export function checkCameraTexts(
  plan: Pick<
    CameraPlanDoc,
    | "pieces"
    | "covers"
    | "hook"
    | "hookUntil"
    | "signs"
    | "big"
    | "steps"
    | "compare"
    | "mark"
    | "closing"
    | "orders"
  >,
  transcript: Transcript,
): CameraPlanProblem[] {
  const problems: CameraPlanProblem[] = [];
  const said = new Set<string>();
  for (const phrase of transcript.phrases) {
    for (const word of phrase.words) {
      if (keptWord(plan, word.id)) for (const n of numbersIn(word.word, true)) said.add(n);
    }
  }
  const invented = (text: string) => [...numbersIn(text, false)].find((n) => !said.has(n));
  for (const text of ["hook", "closing"] as const) {
    const value = plan[text];
    const number = value ? invented(value) : undefined;
    if (number !== undefined) {
      const name = text === "hook" ? "El texto del comienzo" : "La frase de la placa final";
      problems.push({
        message: `${name} dice ${number}, y ese número no se dice en el video.`,
        cover: null,
        text,
      });
    }
    const loose = value ? hanging(value) : null;
    if (number === undefined && loose) {
      const name = text === "hook" ? "El texto del comienzo" : "La frase de la placa final";
      problems.push({
        message: `${name} («${value}») ${loose}: es un pedazo de frase. Tiene que entenderse solo, sin haber visto el video; si no hay una así, dejalo vacío.`,
        cover: null,
        text,
      });
    }
  }
  let before = -1;
  for (const [i, sign] of (plan.signs ?? []).entries()) {
    const name = `El cartel «${sign.text}» (palabra ${sign.at})`;
    let why: string | null = null;
    const number = invented(signParts(sign.text).label);
    if (!keptWord(plan, sign.at)) why = "va sobre una palabra que no quedó en el video.";
    else if (sign.at <= before) why = "no va en orden o repite la palabra del anterior.";
    else if (number !== undefined) why = `dice ${number}, y ese número no se dice en el video.`;
    else before = sign.at;
    if (why) problems.push({ message: `${name}: ${why}`, cover: null, sign: i });
  }
  problems.push(...checkCameraSteps(plan, invented));
  problems.push(...checkCameraCompare(plan, invented));
  problems.push(...checkCameraBig(plan, transcript));
  const { mark } = plan;
  if (mark) {
    const name = `El círculo en la palabra ${mark.at}`;
    const why = !keptWord(plan, mark.at)
      ? "va sobre una palabra que no quedó en el video."
      : !coverOfWord(plan, mark.at)
        ? "va sobre una palabra sin toma encima: se marca algo que se ve en la toma."
        : null;
    if (why) problems.push({ message: `${name}: ${why}`, cover: null, mark: true });
  }
  return problems;
}

/** The least time between two big words, in seconds: the camera opens for each one (ADR 0053). */
const CAMERA_BIG_GAP = 5;

/**
 * The big words (C7): said as they are written, from their word on, with the person in sight (no
 * take over them), and not while the text at the start, a sign, the steps or the comparison are there.
 */
function checkCameraBig(
  plan: Pick<
    CameraPlanDoc,
    "pieces" | "covers" | "hook" | "hookUntil" | "signs" | "big" | "steps" | "compare" | "orders"
  >,
  transcript: Transcript,
): CameraPlanProblem[] {
  const big = plan.big ?? [];
  if (big.length === 0 || checkCameraPieces(plan, transcript).length > 0) return [];
  const heard = new Map(transcript.phrases.flatMap((p) => p.words).map((w) => [w.id, w.word]));
  const pieces = cutPieces(transcript, plan.pieces);
  const second = (id: number) => (wordFrame(transcript, pieces, id, "start") ?? 0) / EDIT_FPS;
  const steps = plan.steps ?? [];
  const spans = [
    steps[0] ? { first: steps[0].at, last: steps.at(-1)?.at ?? 0 } : null,
    plan.compare ? compareSpan(plan.compare) : null,
  ];
  const problems: CameraPlanProblem[] = [];
  let before = -1;
  let previous: { i: number; at: number; text: string } | null = null;
  const asked = (at: number) =>
    (plan.orders ?? []).some((o) => o.done && at >= o.first && at <= o.last);
  for (const [i, { at, text }] of big.entries()) {
    const words = text.split(/\s+/).filter((w) => letters(w) !== "");
    const ids = words.map((_, n) => at + n);
    const signNear = (plan.signs ?? []).some((s) => {
      const after = second(at) - second(s.at);
      return (
        keptWord(plan, s.at) &&
        after >= 0 &&
        after < signFrames(s, second(s.at) * EDIT_FPS, transcript, pieces) / EDIT_FPS
      );
    });
    let why: string | null = null;
    if (!ids.every((id) => keptWord(plan, id)))
      why = "va sobre palabras que no quedaron en el video.";
    else if (words.length === 0 || words.length > CAMERA_BIG_WORDS)
      why = `van de una a ${CAMERA_BIG_WORDS} palabras.`;
    else if (words.some((w, n) => letters(w) !== letters(heard.get(at + n) ?? "")))
      why = "no es lo que se dice desde esa palabra: copialo tal cual.";
    else if (at <= before) why = "no va en orden o se pisa con la anterior.";
    else if (hanging(text)) why = `${hanging(text)}: sola en pantalla no dice nada.`;
    else if (previous && second(at) - second(previous.at) < CAMERA_BIG_GAP && !asked(at))
      why = `viene a menos de ${CAMERA_BIG_GAP} segundos de la anterior: dejá la que más pesa.`;
    else if (ids.some((id) => coverOfWord(plan, id)))
      why = "hay una toma encima: ahí no se ve a la persona.";
    else if (plan.hook && second(at) < hookFrames(plan, transcript, pieces) / EDIT_FPS)
      why = "todavía está el texto del comienzo.";
    else if (signNear) why = "se pisa con un cartel.";
    else if (spans.some((s) => s && at <= s.last && at + words.length > s.first))
      why = "se pisa con los pasos o la comparación.";
    else {
      before = at + words.length - 1;
      // One the person asked for goes in: the one that was too close before it is what is left out.
      if (previous && asked(at) && !asked(previous.at)) {
        if (second(at) - second(previous.at) < CAMERA_BIG_GAP) {
          problems.push({
            message: `La palabra gigante «${previous.text}» (palabra ${previous.at}): viene a menos de ${CAMERA_BIG_GAP} segundos de «${text}», que la persona pidió: sacala.`,
            cover: null,
            big: previous.i,
          });
        }
      }
      previous = { i, at, text };
    }
    if (why) {
      problems.push({
        message: `La palabra gigante «${text}» (palabra ${at}): ${why}`,
        cover: null,
        big: i,
      });
    }
  }
  return problems;
}

/** The take over a word, if any. */
export const coverOfWord = (plan: Pick<CameraPlanDoc, "covers">, at: number) =>
  plan.covers.find((c) => at >= c.first && at <= c.last);

/** The words a comparison is over: from the first thing to the «≠», or to the second thing. */
export function compareSpan(compare: CameraCompare): { first: number; last: number } {
  return { first: compare.a.at, last: Math.max(compare.b.at, compare.versus ?? -1) };
}

/**
 * The comparison (C6b): both things named on words that stayed, the first before the second, the
 * «≠» after both, no numbers nobody said, and not over the same words as the steps or the signs
 * (they go in the same place).
 */
function checkCameraCompare(
  plan: Pick<CameraPlanDoc, "pieces" | "signs" | "steps" | "compare">,
  invented: (text: string) => string | undefined,
): CameraPlanProblem[] {
  const { compare } = plan;
  if (!compare) return [];
  const why: string[] = [];
  for (const card of [compare.a, compare.b]) {
    const name = `«${card.text}» (palabra ${card.at})`;
    const number = invented(card.text);
    if (!keptWord(plan, card.at))
      why.push(`${name} va sobre una palabra que no quedó en el video.`);
    else if (number !== undefined) why.push(`${name} dice ${number}, y no se dice en el video.`);
  }
  if (compare.b.at <= compare.a.at) why.push("la segunda cosa va después de la primera.");
  if (compare.versus !== null) {
    if (!keptWord(plan, compare.versus)) {
      why.push("el «≠» va sobre una palabra que no quedó en el video.");
    } else if (compare.versus <= compare.b.at) {
      why.push("el «≠» va después de nombrar las dos cosas.");
    }
  }
  const span = compareSpan(compare);
  const inside = (at: number) => at >= span.first && at <= span.last;
  const steps = plan.steps ?? [];
  const stepsFirst = steps[0]?.at;
  const stepsLast = steps.at(-1)?.at;
  const overSteps =
    stepsFirst !== undefined &&
    stepsLast !== undefined &&
    stepsFirst <= span.last &&
    stepsLast >= span.first;
  if (overSteps || (plan.signs ?? []).some((s) => inside(s.at))) {
    why.push("se pisa con los pasos o los carteles: van en el mismo lugar. Elegí uno.");
  }
  return why.map((w) => ({ message: `La comparación: ${w}`, cover: null, compare: true }));
}

/**
 * The list of steps (C6a): between 3 and 6, each on its own word that stayed, without numbers
 * nobody said, and not over the same words as the signs (they would say the same twice).
 */
function checkCameraSteps(
  plan: Pick<CameraPlanDoc, "pieces" | "signs" | "steps">,
  invented: (text: string) => string | undefined,
): CameraPlanProblem[] {
  const steps = plan.steps ?? [];
  if (steps.length === 0) return [];
  const why: string[] = [];
  if (steps.length < CAMERA_STEPS_MIN) {
    why.push(
      `son ${steps.length}; una lista va de ${CAMERA_STEPS_MIN} a ${CAMERA_STEPS_MAX}. Si no nombra tantos, dejala vacía.`,
    );
  }
  let before = -1;
  for (const step of steps) {
    const name = `«${step.text}» (palabra ${step.at})`;
    const number = invented(step.text);
    if (!keptWord(plan, step.at))
      why.push(`${name} va sobre una palabra que no quedó en el video.`);
    else if (step.at <= before)
      why.push(`${name} no va en orden o repite la palabra del anterior.`);
    else if (number !== undefined) why.push(`${name} dice ${number}, y no se dice en el video.`);
    before = Math.max(before, step.at);
  }
  const first = steps[0]?.at ?? 0;
  const last = steps.at(-1)?.at ?? 0;
  if ((plan.signs ?? []).some((s) => s.at >= first && s.at <= last)) {
    why.push(
      "se pisan con los carteles. Si cuenta en voz alta («primero», «tres cosas») van carteles; si nombra partes o acciones seguidas sin contarlas, pasos. Nunca los dos.",
    );
  }
  return why.map((w) => ({ message: `Los pasos: ${w}`, cover: null, steps: true }));
}
