import { readFileSync } from "node:fs";
import { z } from "zod";

// What the AI decides about an on-camera video (C0, ADR 0037) and what the code checks of it.

const heardSchema = z.object({
  seconds: z.number(),
  phrases: z.array(
    z.object({
      start: z.number(),
      end: z.number(),
      words: z.array(
        z.object({ id: z.number(), word: z.string(), start: z.number(), end: z.number() }),
      ),
    }),
  ),
});
export type Word = z.infer<typeof heardSchema>["phrases"][number]["words"][number];

export function readHeard(folder: string) {
  const heard = heardSchema.parse(JSON.parse(readFileSync(`${folder}/phrases.json`, "utf8")));
  const spoken = heard.phrases.filter((p) => p.words.length > 0);
  return {
    seconds: heard.seconds,
    sounds: heard.phrases,
    spoken,
    words: spoken.flatMap((p) => p.words),
  };
}
export type Heard = ReturnType<typeof readHeard>;

/** What every filler clip shows, moment by moment: looked at once, before choosing anything. */
export const catalogSchema = z.object({
  moments: z
    .array(
      z.object({
        clip: z.string().max(6),
        from: z.number().min(0),
        to: z.number().min(0),
        /** Only what is seen. */
        shows: z.string().max(160),
        /** Words of the trade it can go with: materials, actions, parts. */
        goesWith: z.array(z.string().max(30)).max(8),
        steady: z.boolean(),
        /** Where what matters is, to crop a horizontal clip. */
        focus: z.enum(["left", "center", "right", "sides"]),
      }),
    )
    .min(1)
    .max(40),
});
export type Catalog = z.infer<typeof catalogSchema>;

const range = { first: z.number().int(), last: z.number().int() };

export const planSchema = z.object({
  idea: z.string().max(400),
  /** What stays of the talk, in order: ranges of words that exist. */
  pieces: z
    .array(z.object({ ...range, why: z.string().max(200) }))
    .min(2)
    .max(30),
  /** Filler over the image while the voice goes on, word by word (not a whole piece). */
  covers: z
    .array(
      z.object({
        ...range,
        /** Position in the catalog. */
        moment: z.number().int().min(0),
        from: z.number().min(0),
        /** `same`: it shows what is said. `related`: a step or a material of the same process. */
        link: z.enum(["same", "related"]),
        why: z.string().max(200),
      }),
    )
    .max(16),
  hook: z.string().max(40),
  /** A short sign when a point of a list starts ("1. Lo que dice"). */
  signs: z.array(z.object({ at: z.number().int(), text: z.string().max(28) })).max(5),
  /** The strong word of a phrase: bigger in the captions, and the camera gets closer. */
  strong: z.array(z.number().int()).max(16),
  /** The captions' spelling: same word, with its accent, capital and punctuation. */
  spelling: z.array(z.object({ id: z.number().int(), word: z.string().max(30) })).max(200),
  music: z.object({
    /** The word where the rhythm comes in (before it, only the chords). */
    beatAt: z.number().int(),
    /** The words said without music, to give them weight; null: none. */
    silence: z.object(range).nullable(),
  }),
  /** The person's face in the recording, from 0 to 1. */
  face: z.object({ x: z.number().min(0).max(1), y: z.number().min(0).max(1) }),
  removed: z.array(z.string().max(200)).max(14),
  doubts: z.array(z.string().max(200)).max(8),
});
export type Plan = z.infer<typeof planSchema>;

export const phraseOf = (heard: Heard, id: number) =>
  heard.spoken.find((p) => p.words.some((w) => w.id === id));

/** When a piece plays: whole pauses at the ends of a stretch, the gap between words inside it. */
export function span(heard: Heard, piece: { first: number; last: number }) {
  const phrase = phraseOf(heard, piece.first);
  const a = heard.words.find((w) => w.id === piece.first);
  const b = heard.words.find((w) => w.id === piece.last);
  if (!phrase || !a || !b) throw new Error("piece without words");
  return {
    start: Math.max(0, phrase.words[0]?.id === a.id ? phrase.start - 0.08 : a.start + 0.02),
    end: Math.min(
      heard.seconds,
      phrase.words.at(-1)?.id === b.id ? phrase.end + 0.12 : b.end + 0.06,
    ),
  };
}

const named = z.object({ at: z.number().int(), text: z.string().min(1).max(16) });

/** The animated graphics: asked apart, over the words that stayed. One or two in a video. */
export const graphicsSchema = z.object({
  /** Steps or parts that are named one after the other: each gets a tick at its word. */
  steps: z.object({ items: z.array(named).min(3).max(6) }).nullable(),
  /** Two things compared; `versus`: the word that says they are different. */
  compare: z.object({ a: named, b: named, versus: z.number().int().nullable() }).nullable(),
  /** The word where something seen in the filler is circled, and what. */
  mark: z.object({ at: z.number().int(), what: z.string().max(60) }).nullable(),
  /** The brand's line at the end, from what the person says. */
  closing: z.string().max(40),
  why: z.string().max(400),
});
export type Graphics = z.infer<typeof graphicsSchema>;

export function checkGraphics(graphics: Graphics, plan: Plan): string[] {
  const kept = plan.pieces.flatMap((p) =>
    Array.from({ length: p.last - p.first + 1 }, (_, i) => p.first + i),
  );
  const errors: string[] = [];
  const steps = graphics.steps?.items.map((i) => i.at) ?? [];
  const ids = [
    ...steps,
    ...(graphics.compare ? [graphics.compare.a.at, graphics.compare.b.at] : []),
    ...(graphics.compare?.versus != null ? [graphics.compare.versus] : []),
    ...(graphics.mark ? [graphics.mark.at] : []),
  ];
  for (const id of ids) if (!kept.includes(id)) errors.push(`La palabra ${id} no quedó.`);
  if (steps.some((id, i) => i > 0 && kept.indexOf(id) <= kept.indexOf(steps[i - 1] ?? 0))) {
    errors.push("Los pasos no van en el orden en que se nombran.");
  }
  const { compare } = graphics;
  if (compare?.versus != null && kept.indexOf(compare.versus) <= kept.indexOf(compare.b.at)) {
    errors.push("El signo de la comparación va después de nombrar las dos cosas.");
  }
  const { mark } = graphics;
  if (mark && !plan.covers.some((c) => mark.at >= c.first && mark.at <= c.last)) {
    errors.push("El círculo va sobre una palabra que tiene toma de apoyo.");
  }
  return errors;
}

/** What was set by hand in the test: the system will need the code or the editor for it. */
export const manualSchema = z.object({
  /** Where each compared thing is seen: second of the recording and box (0 to 1). */
  stills: z
    .array(
      z.object({ second: z.number(), x: z.number(), y: z.number(), w: z.number(), h: z.number() }),
    )
    .max(2),
  /** What is circled, by frame of its clip (pixels of 1080×1920). */
  track: z.array(
    z.object({
      frame: z.number(),
      box: z.tuple([z.number(), z.number(), z.number(), z.number()]),
    }),
  ),
});

/** The letters of a word without accents: what the spelling cannot change. */
const bare = (word: string) =>
  word
    .normalize("NFD")
    .replace(/[^\p{L}\p{N}]/gu, "")
    .toLowerCase();

export function checkPlan(plan: Plan, heard: Heard, catalog: Catalog): string[] {
  const errors: string[] = [];
  const kept: number[] = [];
  plan.pieces.forEach((piece, i) => {
    const phrase = phraseOf(heard, piece.first);
    if (!phrase || piece.last < piece.first || phrase !== phraseOf(heard, piece.last)) {
      errors.push(
        `Pedazo ${i + 1}: las palabras ${piece.first} a ${piece.last} no son de un tramo.`,
      );
      return;
    }
    for (let id = piece.first; id <= piece.last; id++) {
      if (kept.includes(id)) errors.push(`Pedazo ${i + 1}: la palabra ${id} ya está usada.`);
      kept.push(id);
    }
  });
  const here = (id: number, what: string) => {
    if (!kept.includes(id)) errors.push(`${what}: la palabra ${id} no quedó en el video.`);
  };
  let covered = -1;
  plan.covers.forEach((cover, i) => {
    const at = `Toma de apoyo ${i + 1}`;
    here(cover.first, at);
    here(cover.last, at);
    const a = kept.indexOf(cover.first);
    const b = kept.indexOf(cover.last);
    if (a < 0 || b < 0) return;
    if (b < a || a <= covered) errors.push(`${at}: se pisa con la anterior o está al revés.`);
    covered = b;
    const first = heard.words.find((w) => w.id === cover.first);
    // It may stay until the next one starts, or half a second more: build.mts does it.
    const next = heard.words.find((w) => w.id === kept[b + 1]);
    const last = heard.words.find((w) => w.id === cover.last);
    const seconds = (last?.end ?? 0) - (first?.start ?? 0);
    const room = next && next.start >= (last?.end ?? 0) - 0.01 ? 0.5 : 0.2;
    if (seconds >= 0 && seconds + room < 0.7) {
      errors.push(`${at}: dura ${seconds.toFixed(1)} s, no se llega a ver. Sumale palabras.`);
    }
    const moment = catalog.moments[cover.moment];
    if (!moment) errors.push(`${at}: el momento ${cover.moment} no existe.`);
    else if (moment.to - moment.from < 0.5) errors.push(`${at}: el momento es muy corto.`);
  });
  const spell = new Map(heard.words.map((w) => [w.id, w.word]));
  for (const { id, word } of plan.spelling) {
    if (bare(spell.get(id) ?? "") !== bare(word)) {
      errors.push(
        `Ortografía: «${word}» no es la palabra ${id} («${spell.get(id)}»). Solo tildes, mayúsculas y signos.`,
      );
    }
  }
  for (const id of plan.strong) here(id, "Palabra fuerte");
  for (const sign of plan.signs) here(sign.at, `Cartel «${sign.text}»`);
  here(plan.music.beatAt, "Entrada del ritmo");
  if (plan.music.silence) {
    here(plan.music.silence.first, "Silencio");
    here(plan.music.silence.last, "Silencio");
  }
  return errors;
}
