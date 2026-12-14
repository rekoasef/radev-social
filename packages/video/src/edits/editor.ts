import type { EditFormat } from "@radev/core";
import { EDIT_FPS } from "./framing";
import type { EditPlan, EditPlanScene, EditText } from "./plan";

// Lo que hace el editor a mano sobre el plan (ADR 0037, E4): ordenar, recortar, dividir, duplicar y
// borrar escenas, y los textos en pantalla. Funciones puras: el panel las llama y guarda el plan que
// devuelven; el render y los controles leen el mismo plan.

export const MIN_SCENE_SECONDS = 0.5;
export const MAX_SCENE_SECONDS = 30;
export const MIN_SPEED = 0.5;
export const MAX_SPEED = 2;
export const CENTER = { x: 0.5, y: 0.5 } as const;

const round = (n: number) => Math.round(n * 100) / 100;
const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n));

/** Cuánto acerca la imagen cada movimiento: [al empezar, al terminar] la escena. */
export function motionZoom(
  motion: EditPlanScene["motion"],
  kind: "video" | "photo",
): [number, number] {
  switch (motion ?? "auto") {
    case "in":
      return [1, 1.12];
    case "out":
      return [1.12, 1];
    case "none":
      return [1, 1];
    default:
      // Photos move a little more: they have no motion of their own.
      return [1, kind === "photo" ? 1.08 : 1.04];
  }
}

/**
 * El título y los datos que escribe la IA como textos del editor, donde los dibujaba la composición
 * hasta E4: el título arriba y los datos en columna debajo, entrando de a uno.
 */
export function textsFromAi(
  scene: Pick<EditPlanScene, "title" | "chips">,
  format: EditFormat,
): EditText[] {
  const vertical = format === "9x16";
  const texts: EditText[] = [];
  if (scene.title) {
    texts.push({ text: scene.title, style: "title", x: 0.5, y: 0.22, from: 0, until: null });
  }
  const top = scene.title ? (vertical ? 0.42 : 0.5) : 0.22;
  const step = vertical ? 0.07 : 0.13;
  scene.chips.forEach((chip, i) => {
    texts.push({
      text: chip,
      style: "chip",
      x: 0.5,
      y: Math.min(0.92, round(top + i * step)),
      from: round(0.2 + i * 0.4),
      until: null,
    });
  });
  return texts;
}

/**
 * Los textos de una escena tal como se ven: los del editor o los de la IA convertidos. Una lista
 * vacía cuenta como ninguna: la IA a veces la manda junto a su `title` y sus `chips`, y el editor,
 * al guardar, deja esos dos vacíos (así un texto borrado a mano no vuelve).
 */
export const sceneTextsFor = (scene: EditPlanScene, format: EditFormat): EditText[] =>
  scene.texts?.length ? scene.texts : textsFromAi(scene, format);

/**
 * El plan listo para el editor: cada escena y cada texto con su identificador (los que faltan o se
 * repiten salen del lugar, así un plan viejo da siempre los mismos) y el título y los datos de la
 * IA pasados a textos.
 */
export function normalizeEditPlan<T extends Pick<EditPlan, "scenes">>(
  plan: T,
  format: EditFormat,
): T {
  const used = new Set<string>();
  const unique = (wanted: string | undefined, fallback: string) => {
    let id = wanted && !used.has(wanted) ? wanted : fallback;
    for (let n = 2; used.has(id); n++) id = `${fallback}-${n}`;
    used.add(id);
    return id;
  };
  const scenes = plan.scenes.map((scene, i) => {
    const id = unique(scene.id, `s${i + 1}`);
    const texts = sceneTextsFor(scene, format).map((text, k) => ({
      ...text,
      id: unique(text.id, `${id}-t${k + 1}`),
    }));
    return { ...scene, id, title: "", chips: [], texts };
  });
  return { ...plan, scenes };
}

/** Un identificador nuevo para una escena o un texto (el panel usa `crypto.randomUUID`). */
export type NewId = () => string;

/** Las escenas en otro orden: la de `from` pasa al lugar `to`. */
export function moveScene<T extends Pick<EditPlan, "scenes">>(
  plan: T,
  from: number,
  to: number,
): T {
  const scenes = [...plan.scenes];
  const [moved] = scenes.splice(from, 1);
  if (!moved) return plan;
  scenes.splice(clamp(to, 0, scenes.length), 0, moved);
  return { ...plan, scenes };
}

export function deleteScene<T extends Pick<EditPlan, "scenes">>(plan: T, index: number): T {
  if (plan.scenes.length <= 1) return plan;
  return { ...plan, scenes: plan.scenes.filter((_, i) => i !== index) };
}

/** Lo que dura una escena sumada a mano (o la toma entera, si es más corta). */
export const INSERTED_SCENE_SECONDS = 3;
/** El plan admite hasta 20 escenas (`editPlanSchema`). */
export const MAX_SCENES = 20;

/**
 * Una escena nueva con una toma o una foto del material, en el lugar `index` (0: al comienzo). Dura
 * 3 s desde el comienzo de la toma (o la toma entera, si es más corta), sin relato ni textos: el
 * operador la recorta y la completa. Con 20 escenas no suma nada.
 */
export function insertScene<T extends Pick<EditPlan, "scenes">>(
  plan: T,
  index: number,
  asset: { ref: string; kind: "video" | "photo"; seconds: number | null },
  newId: NewId,
): T {
  if (plan.scenes.length >= MAX_SCENES) return plan;
  const available = asset.kind === "video" ? (asset.seconds ?? 0) : INSERTED_SCENE_SECONDS;
  const scene: EditPlanScene = {
    id: newId(),
    asset: asset.ref,
    from: 0,
    seconds: round(
      clamp(
        Math.min(INSERTED_SCENE_SECONDS, available - 0.05),
        MIN_SCENE_SECONDS,
        MAX_SCENE_SECONDS,
      ),
    ),
    say: "",
    title: "",
    chips: [],
    texts: [],
    keepSound: false,
    why: "Sumada a mano.",
  };
  const scenes = [...plan.scenes];
  scenes.splice(clamp(index, 0, scenes.length), 0, scene);
  return { ...plan, scenes };
}

/** Una copia de la escena justo después de ella, con identificadores nuevos. */
export function duplicateScene<T extends Pick<EditPlan, "scenes">>(
  plan: T,
  index: number,
  newId: NewId,
): T {
  const scene = plan.scenes[index];
  if (!scene) return plan;
  const copy: EditPlanScene = {
    ...scene,
    id: newId(),
    texts: scene.texts?.map((text) => ({ ...text, id: newId() })),
  };
  const scenes = [...plan.scenes];
  scenes.splice(index + 1, 0, copy);
  return { ...plan, scenes };
}

/**
 * Corta la escena en dos a `at` segundos de su comienzo. El relato queda en la primera; cada texto
 * va con la parte en la que aparece (el que sigue en pantalla, se va al cortar).
 */
export function splitScene<T extends Pick<EditPlan, "scenes">>(
  plan: T,
  index: number,
  at: number,
  newId: NewId,
): T {
  const scene = plan.scenes[index];
  if (!scene) return plan;
  const cut = round(at);
  if (cut < MIN_SCENE_SECONDS || scene.seconds - cut < MIN_SCENE_SECONDS) return plan;
  const speed = scene.speed ?? 1;
  const texts = scene.texts ?? [];
  const first: EditPlanScene = {
    ...scene,
    seconds: cut,
    texts: scene.texts?.length
      ? texts
          .filter((t) => t.from < cut)
          .map((t) => ({ ...t, until: t.until !== null && t.until <= cut ? t.until : null }))
      : undefined,
  };
  const second: EditPlanScene = {
    ...scene,
    id: newId(),
    from: round(scene.from + cut * speed),
    seconds: round(scene.seconds - cut),
    say: "",
    texts: scene.texts?.length
      ? texts
          .filter((t) => t.from >= cut)
          .map((t) => ({
            ...t,
            from: round(t.from - cut),
            until: t.until === null ? null : round(t.until - cut),
          }))
      : undefined,
  };
  // Without texts of its own, the AI's title and chips stay on the first part only.
  if (!scene.texts?.length) Object.assign(second, { title: "", chips: [] });
  const scenes = [...plan.scenes];
  scenes.splice(index, 1, first, second);
  return { ...plan, scenes };
}

/**
 * Mueve un borde de la escena `delta` segundos del video (positivo: a la derecha). El comienzo
 * corre el tramo dentro de la toma sin pasar el segundo 0; el final alarga o acorta sin pasar el
 * final de la toma (`assetSeconds`, null en fotos). Nunca menos de medio segundo.
 */
export function trimScene(
  scene: EditPlanScene,
  edge: "start" | "end",
  delta: number,
  assetSeconds: number | null,
): EditPlanScene {
  const speed = scene.speed ?? 1;
  const max = Math.min(
    MAX_SCENE_SECONDS,
    assetSeconds === null ? MAX_SCENE_SECONDS : (assetSeconds - scene.from) / speed,
  );
  if (edge === "end") {
    return { ...scene, seconds: round(clamp(scene.seconds + delta, MIN_SCENE_SECONDS, max)) };
  }
  if (assetSeconds === null) {
    // A photo has no span to move: its start only makes it shorter or longer.
    return { ...scene, seconds: round(clamp(scene.seconds - delta, MIN_SCENE_SECONDS, max)) };
  }
  const end = scene.from + scene.seconds * speed;
  const lowest = -scene.from / speed;
  const highest = scene.seconds - MIN_SCENE_SECONDS;
  const shift = clamp(delta, lowest, highest);
  const from = round(Math.max(0, scene.from + shift * speed));
  return { ...scene, from, seconds: round(Math.min(MAX_SCENE_SECONDS, (end - from) / speed)) };
}

/**
 * Corre el tramo dentro de la toma sin cambiar lo que dura: empieza en `from` (sin pasar el
 * comienzo ni el final de la toma). Para elegir el momento justo, como el hachazo de la leña.
 */
export function slideScene(
  scene: EditPlanScene,
  from: number,
  assetSeconds: number | null,
): EditPlanScene {
  if (assetSeconds === null) return scene;
  const span = scene.seconds * (scene.speed ?? 1);
  return { ...scene, from: round(clamp(from, 0, Math.max(0, assetSeconds - span))) };
}

/**
 * Cambia la velocidad sin cambiar el tramo de la toma: la escena dura más o menos en el video.
 * Si a esa velocidad dura más de 30 s, se acorta el tramo.
 */
export function setSceneSpeed(scene: EditPlanScene, speed: number): EditPlanScene {
  const next = round(clamp(speed, MIN_SPEED, MAX_SPEED));
  const span = scene.seconds * (scene.speed ?? 1);
  const seconds = round(clamp(span / next, MIN_SCENE_SECONDS, MAX_SCENE_SECONDS));
  return { ...scene, speed: next, seconds };
}

/** Los cuadros de una escena en el video (al menos uno). */
export const editSceneFrames = (scene: Pick<EditPlanScene, "seconds">) =>
  Math.max(1, Math.round(scene.seconds * EDIT_FPS));

/** En qué cuadro del video empieza cada escena. */
export function editSceneStarts(plan: {
  scenes: readonly Pick<EditPlanScene, "seconds">[];
}): number[] {
  let at = 0;
  return plan.scenes.map((scene) => {
    const start = at;
    at += editSceneFrames(scene);
    return start;
  });
}

/** Qué escena se ve en un cuadro del video y cuántos segundos van de ella. */
export function editSceneAt(
  plan: { scenes: readonly Pick<EditPlanScene, "seconds">[] },
  frame: number,
): { index: number; seconds: number } {
  const starts = editSceneStarts(plan);
  let index = 0;
  for (let i = 0; i < starts.length; i++) {
    if ((starts[i] ?? 0) <= frame) index = i;
  }
  return { index, seconds: round((frame - (starts[index] ?? 0)) / EDIT_FPS) };
}
