import type { EditFormat, EditVoiceSource } from "@radev/core";
import { z } from "zod";
import { editSceneFrames, editSceneStarts, MAX_SCENE_SECONDS } from "./editor";
import { EDIT_FPS } from "./framing";
import type { EditPlan, EditPlanScene } from "./plan";

// La voz y los subtítulos de una edición (ADR 0037, E6). Sin I/O: el worker hace la voz y guarda
// este documento; la composición, el editor y los controles lo leen igual.
//
// Con la voz de IA, todo el relato va en UN pedido (la entonación no se corta) y se corta por
// escena: cada parte suena desde el comienzo de su escena. Con el audio del cliente, una sola parte
// que suena desde el comienzo del video, con las palabras que escuchó Whisper.

export const editVoiceWordSchema = z.object({
  word: z.string().min(1),
  /** Segundos desde el comienzo de su parte. */
  start: z.number().min(0),
  end: z.number().min(0),
});
export type EditVoiceWord = z.infer<typeof editVoiceWordSchema>;

export const editVoicePartSchema = z.object({
  /** El relato de la escena (con el audio del cliente, lo que escuchó Whisper). */
  text: z.string(),
  /** El audio de la parte, relativo a la carpeta de la edición (`voice/<toma>/p01.wav`). */
  audio: z.string().min(1),
  /** Lo que dura el audio de la parte. */
  seconds: z.number().positive(),
  words: z.array(editVoiceWordSchema),
});
export type EditVoicePart = z.infer<typeof editVoicePartSchema>;

export const editVoiceDocSchema = z.object({
  source: z.enum(["elevenlabs", "uploaded"]),
  /** Todo lo que cambia el audio: si coincide, la voz ya pagada se reutiliza. */
  fingerprint: z.string().min(1),
  /** La voz de ElevenLabs (su id del proveedor); null con el audio del cliente. */
  voiceId: z.string().nullable(),
  model: z.string(),
  speed: z.number().nullable(),
  /** Los caracteres pagados (0 con el audio del cliente). */
  characters: z.number().int().min(0),
  /** Voz de IA: una parte por escena con relato, en orden. Audio del cliente: una sola. */
  parts: z.array(editVoicePartSchema).min(1).max(20),
});
export type EditVoiceDoc = z.infer<typeof editVoiceDocSchema>;

/** Lo que la composición necesita de la voz. */
export type EditVoiceTake = Pick<EditVoiceDoc, "source" | "parts">;

const clean = (text: string) => text.replace(/\s+/g, " ").trim();
const round = (n: number) => Math.round(n * 1000) / 1000;
const fmt = (seconds: number) => String(Math.round(seconds * 10) / 10).replace(".", ",");

/** Lo que lee la voz de IA: el relato de cada escena que habla, en orden. */
export const editVoiceTexts = (plan: Pick<EditPlan, "scenes">): string[] =>
  plan.scenes.map((scene) => clean(scene.say)).filter((say) => say.length > 0);

/**
 * Si la voz sirve para este plan: con la voz de IA, el mismo relato en el mismo orden (mover una
 * escena que no habla, recortar o cambiar textos no la invalida). El audio del cliente siempre sirve.
 */
export function voiceMatchesPlan(plan: Pick<EditPlan, "scenes">, take: EditVoiceTake): boolean {
  if (take.source === "uploaded") return true;
  const texts = editVoiceTexts(plan);
  return (
    texts.length === take.parts.length &&
    texts.every((t, i) => t === clean(take.parts[i]?.text ?? ""))
  );
}

/** Un audio de voz en el video: desde qué cuadro suena y cuántos cuadros. */
export type EditVoiceClip = { src: string; at: number; frames: number };
/** Una palabra dicha, en segundos del video; `part`: de qué parte de la voz es. */
export type EditVoiceSpoken = EditVoiceWord & { part: number };
export type EditVoiceTrack = { clips: EditVoiceClip[]; words: EditVoiceSpoken[] };

/** Los cuadros del video entero. */
export const editPlanFrames = (plan: Pick<EditPlan, "scenes">) =>
  plan.scenes.reduce((sum, scene) => sum + editSceneFrames(scene), 0);

/**
 * Dónde suena cada parte de la voz y cuándo se dice cada palabra, en el video. Null si no hay voz o
 * si ya no corresponde al relato (cambió: hay que generarla de nuevo). Una parte que dura más que su
 * escena sigue sonando sobre las que no hablan y se corta donde empieza el relato siguiente.
 */
export function editVoiceTrack(
  plan: Pick<EditPlan, "scenes">,
  take: EditVoiceTake | null,
): EditVoiceTrack | null {
  if (!take || !voiceMatchesPlan(plan, take)) return null;
  const total = editPlanFrames(plan);
  const starts = editSceneStarts(plan);
  const placed: { part: EditVoicePart; at: number }[] = [];
  if (take.source === "uploaded") {
    const part = take.parts[0];
    if (part) placed.push({ part, at: 0 });
  } else {
    plan.scenes.forEach((scene, i) => {
      const part = clean(scene.say) ? take.parts[placed.length] : undefined;
      if (part) placed.push({ part, at: starts[i] ?? 0 });
    });
  }

  const clips: EditVoiceClip[] = [];
  const words: EditVoiceSpoken[] = [];
  placed.forEach(({ part, at }, k) => {
    const limit = placed[k + 1]?.at ?? total;
    const frames = Math.min(Math.ceil(part.seconds * EDIT_FPS), limit - at);
    if (frames <= 0) return;
    clips.push({ src: part.audio, at, frames });
    const offset = at / EDIT_FPS;
    const end = (at + frames) / EDIT_FPS;
    for (const word of part.words) {
      const start = round(offset + word.start);
      if (start >= end) break;
      words.push({ word: word.word, start, end: round(Math.min(end, offset + word.end)), part: k });
    }
  });
  return { clips, words };
}

/** El respiro después de la última palabra de una escena. */
export const VOICE_TAIL_SECONDS = 0.4;

/** Lo que tiene que durar una escena para que entre su parte de la voz, en décimas de segundo. */
export function voicePartNeeds(part: EditVoicePart): number {
  const last = part.words.at(-1)?.end ?? part.seconds;
  return Math.ceil((last + VOICE_TAIL_SECONDS) * 10) / 10;
}

/**
 * Alarga las escenas donde no entra su relato, hasta la última palabra más un respiro (aprobado por
 * el operador el 2026-12-09). Si a la toma no le queda material, la escena empieza antes; si ni así
 * alcanza, queda lo más larga posible y `checkEditVoice` lo avisa. Las escenas más largas que su
 * relato no cambian. `changed`: los números de escena (desde 1) que se alargaron.
 */
export function fitScenesToVoice<T extends Pick<EditPlan, "scenes">>(
  plan: T,
  take: EditVoiceTake,
  assetSeconds: (ref: string) => number | null,
): { plan: T; changed: number[] } {
  if (take.source !== "elevenlabs" || !voiceMatchesPlan(plan, take)) return { plan, changed: [] };
  const changed: number[] = [];
  let k = 0;
  const scenes = plan.scenes.map((scene, i): EditPlanScene => {
    if (!clean(scene.say)) return scene;
    const part = take.parts[k++];
    if (!part) return scene;
    const need = Math.min(MAX_SCENE_SECONDS, voicePartNeeds(part));
    if (scene.seconds >= need) return scene;
    changed.push(i + 1);
    const length = assetSeconds(scene.asset);
    if (length === null) return { ...scene, seconds: need };
    const speed = scene.speed ?? 1;
    const seconds = Math.min(need, Math.floor((length / speed) * 100) / 100);
    const from = Math.max(0, Math.min(scene.from, length - seconds * speed));
    return { ...scene, seconds, from: Math.round(from * 100) / 100 };
  });
  return { plan: { ...plan, scenes }, changed };
}

/**
 * Lo que falta resolver de la voz para exportar (vacío = bien): generarla, generarla de nuevo si
 * cambió el relato, o alargar una escena donde no entra. Con el audio del cliente: escucharlo (para
 * los subtítulos) y que el video no lo corte.
 */
export function checkEditVoice(
  plan: Pick<EditPlan, "scenes">,
  take: EditVoiceTake | null,
  voice: EditVoiceSource,
): string[] {
  if (voice === "none") return [];
  if (voice === "uploaded") {
    if (!take) return ["Falta preparar tu voz («Preparar la voz»): de ahí salen los subtítulos."];
    const total = editPlanFrames(plan) / EDIT_FPS;
    const seconds = take.parts[0]?.seconds ?? 0;
    return seconds > total + 0.3
      ? [
          `Tu audio dura ${fmt(seconds)} s y el video ${fmt(total)} s: alargá el video para que no se corte.`,
        ]
      : [];
  }
  if (editVoiceTexts(plan).length === 0) return [];
  if (!take) return ["Falta generar la voz («Generar voz»)."];
  if (!voiceMatchesPlan(plan, take)) {
    return ["Cambiaste el relato después de generar la voz: generala de nuevo."];
  }
  const problems: string[] = [];
  let k = 0;
  plan.scenes.forEach((scene, i) => {
    if (!clean(scene.say)) return;
    const part = take.parts[k++];
    if (!part) return;
    const need = voicePartNeeds(part);
    if (need > scene.seconds + 0.05) {
      problems.push(
        `Escena ${i + 1}: el relato necesita ${fmt(need)} s y la escena dura ${fmt(scene.seconds)} s.`,
      );
    }
  });
  return problems;
}

/** Cuánto baja la música: los tramos (en cuadros) en que la voz habla, juntando pausas cortas. */
export function voiceWindows(words: readonly EditVoiceSpoken[]): [number, number][] {
  const windows: [number, number][] = [];
  for (const word of words) {
    const start = Math.floor(word.start * EDIT_FPS);
    const end = Math.ceil(word.end * EDIT_FPS);
    const last = windows.at(-1);
    // A pause shorter than this keeps the music down.
    if (last && start - last[1] < 0.7 * EDIT_FPS) last[1] = Math.max(last[1], end);
    else windows.push([start, end]);
  }
  return windows;
}

// ───────────── subtítulos ─────────────

export type EditCaptions = NonNullable<EditPlan["captions"]>;
export type EditCaptionSize = EditCaptions["size"];

/** Lo que eligió el operador o, si no, se ven si hay voz, en el tercio de abajo y medianos. */
export function captionsOf(
  plan: Pick<EditPlan, "captions">,
  format: EditFormat,
  voice: EditVoiceSource,
): EditCaptions {
  return (
    plan.captions ?? { show: voice !== "none", y: format === "9x16" ? 0.72 : 0.84, size: "medium" }
  );
}

/** El tamaño de la letra de los subtítulos, sobre un lado corto de 1080 px. */
export const CAPTION_FONT_SIZE: Record<EditCaptionSize, number> = {
  small: 60,
  medium: 76,
  large: 92,
};

/** Hasta cuántas palabras se ven juntas (como en la prueba de la casa). */
const GROUP_WORDS = 3;
/** Cuánto sigue a la vista un grupo después de su última palabra, si no viene otro. */
const GROUP_LINGER = 0.5;

export type EditCaptionGroup<W extends EditVoiceSpoken = EditVoiceSpoken> = {
  words: W[];
  start: number;
  end: number;
};

/**
 * Las palabras en grupos cortos: hasta 3, cortando en la puntuación y donde cambia la parte de la
 * voz (o el pedazo, en un video a cámara). La palabra fuerte (`strong`) va sola. Cada grupo se ve
 * desde su primera palabra hasta que empieza el siguiente (o medio segundo después de su última
 * palabra).
 */
export function captionGroups<W extends EditVoiceSpoken & { strong?: boolean; hidden?: boolean }>(
  all: readonly W[],
): EditCaptionGroup<W>[] {
  // Las que ya dice un texto grande (ADR 0053).
  const groups: W[][] = [];
  let current: W[] = [];
  const close = () => {
    if (current.length > 0) groups.push(current);
    current = [];
  };
  for (const word of all) {
    // Lo que queda a cada lado no se junta: se leería una frase que nadie dijo.
    if (word.hidden) {
      close();
      continue;
    }
    if (current[0]?.part !== word.part || word.strong) close();
    current.push(word);
    if (word.strong || current.length >= GROUP_WORDS || /[.,:;?!…]$/.test(word.word)) close();
  }
  close();
  return groups.map((group) => {
    const first = group[0] as W;
    const last = group.at(-1) as W;
    // También se va cuando empieza una palabra que dice el texto grande.
    const next = all[all.indexOf(last) + 1];
    const linger = last.end + GROUP_LINGER;
    return { words: group, start: first.start, end: Math.min(linger, next?.start ?? linger) };
  });
}

/** El grupo que se ve en `seconds` del video, o null. */
export function captionAt<W extends EditVoiceSpoken>(
  groups: readonly EditCaptionGroup<W>[],
  seconds: number,
): EditCaptionGroup<W> | null {
  for (const group of groups) {
    if (seconds >= group.start && seconds < group.end) return group;
  }
  return null;
}
