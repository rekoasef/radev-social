// The «Panel» layout (ADR 0054): while something is explained, a light panel takes the top of the
// frame with one scene after another, and the person stays below, cut out in front of its edge. The
// AI chooses the blocks and fills them in; how they look is code. Everything is tied to a word, as
// in the rest of the cut. No I/O.
import { z } from "zod";
import { COLOR_LOOKS, type ColorSettings, NATURAL_COLOR } from "../color";
import { EDIT_FPS } from "../edits/framing";
import type { Transcript } from "../transcript";
import { type CutPiece, cutFrames, wordFrame } from "./cut";
import type { FaceSample } from "./face-track";
import { GRAPHIC_ICONS } from "./graphic-icons";
import { letters } from "./letters";
import { numbersIn } from "./numbers";
import { cardPhotoSchema } from "./photo";

export const PANEL_SCENES_MAX = 10;
export const PANEL_ITEMS_MAX = 5;
export const PANEL_CHAPTERS_MAX = 6;
export const PANEL_DEMOS_MAX = 4;
/** The most the small line of a scene, an item and a chapter can say. */
export const PANEL_TITLE_MAX = 40;
export const PANEL_ITEM_MAX = 28;
export const PANEL_CHAPTER_MAX = 20;

const word = z.number().int().min(0);

export const panelSceneKindSchema = z.enum([
  "title",
  "cards",
  "list",
  "flow",
  "compare",
  "show",
  "photos",
]);
export type PanelSceneKind = z.infer<typeof panelSceneKindSchema>;
/** What a real picture is seen in. */
export const panelFrameSchema = z.enum(["photo", "window", "phone"]);

const itemShape = {
  /** The word it comes in on: when it is named, never before. */
  at: word,
  text: z.string().trim().max(PANEL_ITEM_MAX),
  icon: z.enum(GRAPHIC_ICONS).nullable(),
};
const sceneShape = {
  kind: panelSceneKindSchema,
  at: word,
  /** The last word while it is seen. */
  until: word,
  /** The small line above; in `title`, what goes before the strong word. Empty: none. */
  title: z.string().trim().max(PANEL_TITLE_MAX),
  frame: panelFrameSchema.nullable(),
  /** The captions stay, because the scene does not say what is being said. */
  captions: z.boolean(),
};
const chapterSchema = z.object({
  at: word,
  text: z.string().trim().min(1).max(PANEL_CHAPTER_MAX),
});

/** What the AI answers; null: the video has nothing to explain. */
export const panelAnswerSchema = z.object({
  scenes: z
    .array(
      z.object({
        ...sceneShape,
        items: z
          .array(
            z.object({
              ...itemShape,
              /** The moment of the catalog it shows; null: no picture. */
              moment: z.string().max(16).nullable(),
            }),
          )
          .min(1)
          .max(PANEL_ITEMS_MAX),
      }),
    )
    .max(PANEL_SCENES_MAX),
  chapters: z.array(chapterSchema).max(PANEL_CHAPTERS_MAX),
});
export type PanelAnswer = z.infer<typeof panelAnswerSchema>;

const panelItemSchema = z.object({ ...itemShape, photo: cardPhotoSchema.nullable() });
export type PanelItem = z.infer<typeof panelItemSchema>;
const panelSceneSchema = z.object({
  ...sceneShape,
  items: z.array(panelItemSchema).min(1).max(PANEL_ITEMS_MAX),
});
export type PanelScene = z.infer<typeof panelSceneSchema>;
export const cameraPanelSchema = z.object({
  scenes: z.array(panelSceneSchema).max(PANEL_SCENES_MAX),
  chapters: z.array(chapterSchema).max(PANEL_CHAPTERS_MAX),
});
export type CameraPanelDoc = z.infer<typeof cameraPanelSchema>;

/**
 * What is said is done on the picture itself: the looks go by when «filtros» is said, or the light
 * comes on when «luz» is.
 */
export const demoSchema = z.object({
  at: word,
  until: word,
  kind: z.enum(["filters", "light"]),
});
export type CameraDemo = z.infer<typeof demoSchema>;

/** The most things the AI asks to be shown in a video. */
export const PANEL_ASKS_MAX = 3;
/**
 * Something said that a real picture would show, and nobody uploaded: the AI asks for it, and the
 * operator uploads it from the editor. `at` and `until`: the words it would be seen on.
 */
export const panelAskSchema = z.object({
  at: word,
  until: word,
  what: z.string().trim().min(1).max(140),
  frame: panelFrameSchema,
});
export type PanelAsk = z.infer<typeof panelAskSchema>;

export const PANEL_KIND_LABELS: Record<PanelSceneKind, { name: string; hint: string }> = {
  title: { name: "Título", hint: "Una frase con su palabra fuerte" },
  cards: { name: "Tarjetas", hint: "Con ícono; se suman al nombrarlas" },
  list: { name: "Lista", hint: "Numerada, de arriba a abajo" },
  flow: { name: "Pasos con flecha", hint: "Uno lleva al otro" },
  compare: { name: "Comparación", hint: "Dos cosas frente a frente" },
  show: { name: "Imagen", hint: "Una toma o foto tuya en el panel" },
  photos: { name: "Fotos", hint: "Varias, en abanico" },
};
export const DEMO_LABELS: Record<CameraDemo["kind"], { name: string; hint: string }> = {
  filters: { name: "Mostrar filtros", hint: "Los colores del video van cambiando" },
  light: { name: "Encender la luz", hint: "La imagen se aclara en esa palabra" },
};

/** How many items each kind of scene can have. */
export const PANEL_ITEMS: Record<PanelSceneKind, [number, number]> = {
  title: [1, 1],
  cards: [1, 4],
  list: [2, 5],
  flow: [2, 3],
  compare: [2, 2],
  show: [1, 1],
  photos: [2, 3],
};
/** The kinds that are nothing without a picture. */
export const PANEL_NEEDS_PHOTO: ReadonlySet<PanelSceneKind> = new Set(["show", "photos"]);

// ───────────── time ─────────────

type Span = { from: number; frames: number };
type PanelSource = Pick<CameraPanelDoc, "scenes" | "chapters">;

/** It is down when the first word of its scene is said. */
const LEAD = 8;
/** How long it takes to come down and to leave. */
const DOWN = 13;
const UP = 9;
/** Between two scenes closer than this the panel does not leave. */
const TOGETHER = 2 * EDIT_FPS;
/** Less than this, a scene is not understood. */
const SHORTEST = EDIT_FPS;

export type PlacedScene = Span & {
  /** Its place in the plan. */
  index: number;
  items: { index: number; at: number }[];
};

/**
 * When the panel is down (`runs`) and when each scene is seen: from its word until the next one
 * comes, so the panel is never empty. `first` and `last`: the frames it can be in (after the text at
 * the start, before the end).
 */
export function placePanel(
  panel: PanelSource,
  transcript: Transcript,
  pieces: readonly CutPiece[],
  room: { first: number; last: number },
): { scenes: PlacedScene[]; runs: Span[]; chapters: (Span & { text: string })[] } {
  const raw = panel.scenes
    .flatMap((scene, index) => {
      const at = wordFrame(transcript, pieces, scene.at, "start");
      const said = wordFrame(transcript, pieces, scene.until, "end");
      if (at === null || said === null) return [];
      const from = Math.max(at, room.first);
      return [{ index, from, to: Math.min(said + 10, room.last), scene }];
    })
    .sort((a, b) => a.from - b.from);
  // One right after another, with nothing to show until its first thing: the one before waits for it.
  const shown = raw.map((s, i) => {
    const before = raw[i - 1];
    const first = s.scene.items[0];
    const at = first && !s.scene.title ? wordFrame(transcript, pieces, first.at, "start") : null;
    const waits = before && s.from - before.to < TOGETHER && at !== null;
    return waits && at > s.from && s.to - at >= SHORTEST ? { ...s, from: at } : s;
  });
  const spans = shown
    .map((s, i) => {
      const next = raw[i + 1];
      const joined = next && next.from - s.to < TOGETHER;
      return { ...s, to: Math.min(room.last, joined ? (shown[i + 1]?.from ?? next.from) : s.to) };
    })
    .filter((s) => s.to - s.from >= SHORTEST);
  const scenes = spans.map(({ index, from, to, scene }) => ({
    index,
    from,
    frames: to - from,
    items: scene.items.flatMap((item, i) => {
      const at = wordFrame(transcript, pieces, item.at, "start");
      return at === null || at >= to ? [] : [{ index: i, at: Math.max(from, at) }];
    }),
  }));
  const runs: Span[] = [];
  for (const scene of scenes) {
    const last = runs.at(-1);
    const end = scene.from + scene.frames;
    if (last && scene.from <= last.from + last.frames) last.frames = end - last.from;
    else {
      const after = last ? last.from + last.frames : room.first;
      const from = Math.max(after, scene.from - LEAD);
      runs.push({ from, frames: end - from });
    }
  }
  const named = panel.chapters
    .flatMap(({ at, text }) => {
      const from = wordFrame(transcript, pieces, at, "start");
      return from === null ? [] : [{ from, text }];
    })
    .sort((a, b) => a.from - b.from);
  const talk = cutFrames(pieces);
  const chapters = named.map(({ from, text }, i) => ({
    text,
    from,
    frames: (named[i + 1]?.from ?? talk) - from,
  }));
  return { scenes, runs, chapters };
}

/** How far down the panel is, from 0 (out) to 1; it goes a little past when it lands. */
export function panelDown(runs: readonly Span[], frame: number): number {
  const run = runs.find((r) => frame >= r.from && frame < r.from + r.frames);
  if (!run) return 0;
  const since = Math.min(1, (frame - run.from + 1) / DOWN) - 1;
  const come = 1 + 2.1 * since ** 3 + 1.1 * since ** 2;
  const left = (run.from + run.frames - 1 - frame) / UP;
  return left >= 1 ? come : Math.min(come, 1 - (1 - left) ** 2);
}

/** Something that was there leaves when the panel comes; what starts with it down is not seen. */
export function beforePanel<T extends Span>(runs: readonly Span[], one: T): T | null {
  if (runs.some((r) => one.from >= r.from && one.from < r.from + r.frames)) return null;
  const next = runs.find((r) => r.from > one.from);
  const frames = next ? Math.min(one.frames, next.from - one.from) : one.frames;
  return { ...one, frames };
}

// ───────────── what is said, done ─────────────

export type DemoSpan = Span & { kind: CameraDemo["kind"] };
/** Less than this, the change is not seen. */
const DEMO_SHORTEST = 30;

export function placeDemos(
  demos: readonly CameraDemo[],
  transcript: Transcript,
  pieces: readonly CutPiece[],
): DemoSpan[] {
  return demos.flatMap(({ at, until, kind }) => {
    const from = wordFrame(transcript, pieces, at, "start");
    const to = wordFrame(transcript, pieces, until, "end");
    if (from === null || to === null) return [];
    return [{ kind, from, frames: Math.max(DEMO_SHORTEST, to - from) }];
  });
}

const DEMO_LOOKS: readonly ColorSettings[] = [
  COLOR_LOOKS.warm.color,
  COLOR_LOOKS.cold.color,
  { ...COLOR_LOOKS.vivid.color, saturation: 45 },
];

/** The footage's color on a frame: the video's own but while a demo goes on. */
export function colorOn(
  color: ColorSettings | null,
  demos: readonly DemoSpan[],
  frame: number,
): ColorSettings | null {
  const demo = demos.find((d) => frame >= d.from && frame < d.from + d.frames);
  if (!demo) return color;
  const p = (frame - demo.from) / demo.frames;
  if (demo.kind === "filters") return DEMO_LOOKS[Math.floor(p * DEMO_LOOKS.length)] ?? color;
  // It goes dark on the word and comes up past where it was, to be noticed.
  const own = color ?? NATURAL_COLOR;
  const dark = Math.min(1, p / 0.2) - Math.min(1, Math.max(0, p - 0.3) / 0.25);
  const over = p < 0.55 ? 0 : Math.sin(((p - 0.55) / 0.45) * Math.PI);
  const level = (n: number) => Math.round(Math.min(100, Math.max(-100, n)));
  return {
    ...own,
    light: level(own.light - dark * (own.light + 30) + over * 15),
    saturation: level(own.saturation - dark * 25),
  };
}

// ───────────── place ─────────────

/** How tall the panel is, in parts of a vertical frame. */
export const PANEL_HEIGHT = 700 / 1920;
/** Where the top of the head goes: over the edge once it is cut out; under it, while it is not. */
const HEAD = { cutOut: 505 / 1920, whole: 725 / 1920 };
const PANEL_ZOOM = 1.1;
/** The picture cannot start under the panel's edge: there would be black. */
const LOWEST = 0.345;

/** Where the picture goes under the panel: its corner, in parts of the frame, once `zoom` is on. */
export function panelPlace(
  face: Pick<FaceSample, "x" | "y"> & { h?: number | undefined },
  cutOut: boolean,
): { x: number; y: number; zoom: number } {
  const zoom = PANEL_ZOOM;
  const head = Math.max(0, face.y - (face.h ? face.h * 0.85 : 0.12));
  const wanted = (cutOut ? HEAD.cutOut : HEAD.whole) - head * zoom;
  return {
    zoom,
    x: Math.min(0, Math.max(1 - zoom, 0.5 - face.x * zoom)),
    y: Math.min(LOWEST, Math.max(1 - zoom, wanted)),
  };
}

// ───────────── the AI's ─────────────

/**
 * What is wrong with the scenes (empty = good): on words that stayed, in order, long enough to be
 * understood, with what each kind needs, and saying only what was said or what the client wrote.
 */
export function checkPanel(
  panel: PanelSource | null | undefined,
  transcript: Transcript,
  pieces: readonly CutPiece[],
  given: string,
): { scene: number; message: string }[] {
  const kept = (id: number) => pieces.some((p) => id >= p.first && id <= p.last);
  const spoken = transcript.phrases.flatMap((p) => p.words.map((w) => w.word));
  const known = new Set([...spoken, ...given.split(/[\s/]+/)].map(letters));
  const numbers = new Set([
    ...spoken.flatMap((w) => [...numbersIn(w, true)]),
    ...numbersIn(given, true),
  ]);
  let before = -1;
  return (panel?.scenes ?? []).flatMap((scene, i) => {
    const { at, until, items, kind } = scene;
    const from = wordFrame(transcript, pieces, at, "start");
    const to = wordFrame(transcript, pieces, until, "end");
    const seconds = from === null || to === null ? 0 : (to - from) / EDIT_FPS;
    const texts = [scene.title, ...items.map((item) => item.text)].filter(Boolean);
    const strange = texts
      .flatMap((t) => t.split(/[\s/]+/))
      .find((w) => letters(w).length > 3 && !known.has(letters(w)));
    const number = texts.flatMap((t) => [...numbersIn(t, false)]).find((n) => !numbers.has(n));
    const [least, most] = PANEL_ITEMS[kind];
    const late = items.find((item, n) => item.at < (items[n - 1]?.at ?? at) || item.at > until);
    const why =
      !kept(at) || !kept(until) || until < at
        ? "`at` y `until` tienen que ser palabras que quedan, `until` después de `at`."
        : at <= before
          ? "se pisa con la escena anterior o no va en orden."
          : seconds < 1.2 || seconds > 12
            ? `dura ${seconds.toFixed(1)} s: tiene que durar entre 1,2 y 12.`
            : items.length < least || items.length > most
              ? `tiene ${items.length} elementos y \`${kind}\` lleva ${least === most ? least : `entre ${least} y ${most}`}.`
              : late
                ? `«${late.text}» va en una palabra que está fuera de la escena o desordenada.`
                : items.some((item) => !kept(item.at))
                  ? "un elemento va en una palabra que no quedó en el video."
                  : PANEL_NEEDS_PHOTO.has(kind) && items.some((item) => !item.photo)
                    ? "le falta la imagen: `moment` tiene que ser un `id` del catálogo."
                    : !PANEL_NEEDS_PHOTO.has(kind) && items.some((item) => !item.text)
                      ? "hay un elemento sin texto."
                      : number !== undefined
                        ? `dice ${number}, y ese número no se dice ni lo dio el cliente.`
                        : strange
                          ? `dice «${strange}», y eso no se dice ni lo escribió el cliente: usá sus palabras.`
                          : null;
    before = Math.max(before, until);
    return why ? [{ scene: i, message: `Escena ${i + 1} del panel (palabra ${at}): ${why}` }] : [];
  });
}

/** Cards that would be seen for less than this join the ones that come next. */
const HURRIED = 1.6 * EDIT_FPS;
const CARDS_TOGETHER = 3;

/**
 * Nothing comes in before it is named (ADR 0054): what the AI put on an earlier word of its scene
 * goes to the one that says it. Without a title the scene waits too, so the panel is not empty; if
 * that leaves no time to see it, its cards go with the next ones.
 */
export function panelOnItsWords(
  panel: CameraPanelDoc,
  transcript: Transcript,
  pieces: readonly CutPiece[],
): CameraPanelDoc {
  const words = pieces.flatMap((piece) =>
    transcript.phrases
      .flatMap((p) => p.words)
      .filter((w) => w.id >= piece.first && w.id <= piece.last),
  );
  const saidAt = (text: string, from: number, until: number) => {
    const wanted = text.split(/\s+/).map(letters).filter(Boolean);
    if (wanted.length === 0) return null;
    const i = words.findIndex(
      (w, n) =>
        w.id >= from &&
        w.id <= until &&
        wanted.every((s, k) => letters(words[n + k]?.word ?? "") === s),
    );
    return words[i]?.id ?? null;
  };
  const waited = new Set<PanelScene>();
  const scenes = panel.scenes.map((scene) => {
    let before = scene.at;
    const items = scene.items.map((item) => {
      const at = Math.max(before, saidAt(item.text, item.at, scene.until) ?? item.at);
      before = at;
      return { ...item, at };
    });
    const first = items[0]?.at ?? scene.at;
    const waits = !scene.title && first > (scene.items[0]?.at ?? first);
    const placed = { ...scene, items, at: waits ? first : scene.at };
    if (waits) waited.add(placed);
    return placed;
  });
  const joined: PanelScene[] = [];
  for (const scene of scenes) {
    const last = joined.at(-1);
    const starts = last && wordFrame(transcript, pieces, last.at, "start");
    const ends = last && wordFrame(transcript, pieces, last.until, "end");
    const next = wordFrame(transcript, pieces, scene.at, "start");
    const together =
      last &&
      waited.has(last) &&
      starts != null &&
      ends != null &&
      next !== null &&
      ends - starts < HURRIED &&
      next - ends < TOGETHER &&
      last.kind === "cards" &&
      scene.kind === "cards" &&
      !scene.title &&
      last.items.length + scene.items.length <= CARDS_TOGETHER;
    if (together) {
      joined[joined.length - 1] = {
        ...last,
        until: scene.until,
        captions: last.captions && scene.captions,
        items: [...last.items, ...scene.items],
      };
    } else joined.push(scene);
  }
  return { ...panel, scenes: joined };
}

/** The scene on other words, with what comes in on each one. */
export function rewordScene(
  scene: PanelScene,
  at: number,
  until: number,
  to: (id: number) => number,
): PanelScene {
  const inside = (id: number) => Math.min(until, Math.max(at, to(id)));
  return {
    ...scene,
    at,
    until,
    items: scene.items.map((item) => ({ ...item, at: inside(item.at) })),
  };
}

/** The panel after some words went out: a scene goes with its first word; an item, with its own. */
export function keepPanel(panel: CameraPanelDoc, kept: ReadonlySet<number>): CameraPanelDoc {
  const scenes = panel.scenes.flatMap((scene) => {
    const items = scene.items.filter((item) => kept.has(item.at));
    const until = [...kept].filter((id) => id >= scene.at && id <= scene.until).at(-1);
    return kept.has(scene.at) && until !== undefined && items.length > 0
      ? [{ ...scene, until, items }]
      : [];
  });
  return { scenes, chapters: panel.chapters.filter((c) => kept.has(c.at)) };
}
