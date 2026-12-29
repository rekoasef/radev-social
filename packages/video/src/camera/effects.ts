// The effects the AI decides (ADR 0053, D3): on which cut there is a transition and which one, and
// where something hits, shakes or lights up. What is not asked for is a plain cut. The code finds
// the frame of each one and leaves out what would not be seen or would break the picture. No I/O.
import { z } from "zod";
import type { Transcript } from "../transcript";
import { ACCENT_FRAMES, type CameraAccent } from "./accents";
import { type CutPiece, wordFrame } from "./cut";
import {
  CAMERA_TRANSITION_FRAMES,
  CAMERA_TRANSITION_LABELS,
  type CameraTransitionCue,
  cameraTransitionSchema,
} from "./transitions";

export const CAMERA_EFFECTS_MAX = 24;

const accentSchema = z.enum(["punch", "shake", "leak"]);
export const cameraEffectKindSchema = z.enum([
  ...cameraTransitionSchema.options,
  ...accentSchema.options,
]);
export type CameraEffectKind = z.infer<typeof cameraEffectKindSchema>;

const { none: _none, ...TRANSITIONS } = CAMERA_TRANSITION_LABELS;
export const CAMERA_EFFECT_LABELS: Record<CameraEffectKind, { name: string; hint: string }> = {
  ...TRANSITIONS,
  punch: { name: "Golpe de zoom", hint: "Entra de golpe y vuelve, sobre una palabra." },
  shake: { name: "Temblor", hint: "La imagen tiembla un instante." },
  leak: { name: "Luz cálida", hint: "Una luz cruza la imagen." },
};

export const cameraEffectSchema = z.object({
  /** A transition: the first word after the change. The others: the word they land on. */
  at: z.number().int().min(0),
  kind: cameraEffectKindSchema,
  /** For the operator. */
  why: z.string().trim().max(240),
});
export type CameraEffect = z.infer<typeof cameraEffectSchema>;

export const isTransition = (kind: CameraEffectKind) =>
  cameraTransitionSchema.safeParse(kind).success;

type Span = { from: number; frames: number };
/** A take over the image, with the words it covers. */
type Cover = Span & { split: boolean; first: number; last: number };

export type EffectsScene = {
  transcript: Transcript;
  pieces: readonly CutPiece[];
  covers: readonly Cover[];
  /** What has to stay in its place: the texts behind the person, the logo beside the face. */
  still: readonly Span[];
};

const meets = (spans: readonly Span[], from: number, to: number) =>
  spans.some((s) => from < s.from + s.frames && to > s.from);

/** The frame where the picture changes at a word, or why it does not. */
function changeAt(id: number, { transcript, pieces, covers }: EffectsScene): number | string {
  const cover = covers.find((c) => c.first === id);
  if (cover) return cover.from;
  const words = transcript.phrases
    .flatMap((p) => p.words.map((w) => w.id))
    .filter((w) => pieces.some((p) => w >= p.first && w <= p.last));
  const before = words[words.indexOf(id) - 1];
  const left = covers.find((c) => c.last === before);
  if (left) return left.from + left.frames;
  const piece = pieces.slice(1).find((p) => p.first === id);
  if (!piece)
    return "ahí no hay ningún corte: una transición va en la primera palabra después de un corte, donde entra una toma o donde se vuelve a la persona.";
  const hidden = covers.some(
    (c) => !c.split && piece.from > c.from && piece.from < c.from + c.frames,
  );
  return hidden ? "ese corte queda tapado por una toma y no se ve." : piece.from;
}

/** Each effect on its frame, in order, and what cannot be, with the reason (in Spanish, for the AI). */
export function placeEffects(
  effects: readonly CameraEffect[],
  scene: EffectsScene,
): {
  placed: { index: number; kind: CameraEffectKind; at: number }[];
  problems: { index: number; why: string }[];
} {
  const { transcript, pieces, covers, still } = scene;
  const talk = pieces.reduce((last, p) => Math.max(last, p.from + p.frames), 0);
  const placed: { index: number; kind: CameraEffectKind; at: number }[] = [];
  const problems: { index: number; why: string }[] = [];
  const taken: { from: number; to: number }[] = [];
  for (const [index, { at: id, kind }] of effects.entries()) {
    const no = (why: string) => problems.push({ index, why });
    const moves = isTransition(kind);
    if (!pieces.some((p) => id >= p.first && id <= p.last)) {
      no("va en una palabra que no quedó en el video.");
      continue;
    }
    const at = moves ? changeAt(id, scene) : wordFrame(transcript, pieces, id, "start");
    if (at === null || typeof at === "string") {
      no(at ?? "no se encuentra esa palabra.");
      continue;
    }
    const { before, after } = moves
      ? CAMERA_TRANSITION_FRAMES[cameraTransitionSchema.parse(kind)]
      : ACCENT_FRAMES[accentSchema.parse(kind)];
    const [from, to] = [at - before, at + after];
    if (from < 0 || to > talk) no("está demasiado cerca del comienzo o del final.");
    else if ((moves || kind === "punch") && meets(still, from, to)) {
      no("mueve la imagen mientras hay un texto gigante o el logo: ponelo en otro lado.");
    } else if (
      moves &&
      meets(
        covers.filter((c) => c.split),
        from,
        to,
      )
    ) {
      no("cae en una pantalla partida, y se movería solo media imagen.");
    } else if (
      (kind === "punch" || kind === "shake") &&
      meets(
        covers.filter((c) => !c.split),
        from,
        to,
      )
    ) {
      no("la persona está tapada por una toma y no se vería.");
    } else if (taken.some((t) => from < t.to && to > t.from)) {
      no("se pisa con otro efecto: dejá uno.");
    } else {
      taken.push({ from, to });
      placed.push({ index, kind, at });
    }
  }
  return { placed: placed.sort((a, b) => a.at - b.at), problems };
}

/** What the picture does, for the composition: each one goes to the other side than the one before. */
export function effectCues(placed: readonly { kind: CameraEffectKind; at: number }[]): {
  transitions: CameraTransitionCue[];
  accents: CameraAccent[];
} {
  const transitions: CameraTransitionCue[] = [];
  const accents: CameraAccent[] = [];
  for (const { kind, at } of placed) {
    const transition = cameraTransitionSchema.safeParse(kind);
    if (transition.success) {
      transitions.push({ kind: transition.data, at, side: transitions.length % 2 ? -1 : 1 });
    } else accents.push({ kind: accentSchema.parse(kind), at, side: 1 });
  }
  return { transitions, accents };
}
