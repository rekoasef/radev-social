import { EDIT_FPS } from "./framing";
import type { EditPlan, EditPlanScene } from "./plan";

// Color, transiciones y audio del editor (ADR 0037, E5). Sin React: la composición, el panel y los
// tests leen lo mismo. Los filtros son CSS (más una capa de color): Remotion renderiza en Chrome,
// así que en el render salen igual que en el reproductor.

export type EditFilter = NonNullable<EditPlanScene["filter"]>;
export type EditFilterPreset = EditFilter["preset"];
export type EditTransition = NonNullable<EditPlanScene["transition"]>;

export const NO_FILTER: EditFilter = { preset: "none", brightness: 1, contrast: 1, saturation: 1 };

type PresetLook = {
  /** Filtro CSS propio del preset, antes de los ajustes del operador. */
  css: string;
  /** Capa de color encima de la imagen (`soft-light`), o null. */
  tint: string | null;
  vignette: boolean;
};

export const FILTER_PRESETS: Record<EditFilterPreset, PresetLook> = {
  none: { css: "", tint: null, vignette: false },
  warm: { css: "saturate(1.1)", tint: "rgba(255,150,50,0.22)", vignette: false },
  cool: { css: "saturate(0.95)", tint: "rgba(60,140,255,0.22)", vignette: false },
  vivid: { css: "saturate(1.45) contrast(1.08)", tint: null, vignette: false },
  bw: { css: "grayscale(1) contrast(1.1)", tint: null, vignette: false },
  cinema: { css: "contrast(1.12) saturate(0.85)", tint: "rgba(0,90,110,0.16)", vignette: true },
};

const fmt = (n: number) => String(Math.round(n * 100) / 100);

/** El filtro CSS de una escena (vacío si no tiene ninguno). */
export function filterCss(filter: EditFilter | undefined): string {
  if (!filter) return "";
  const parts = [FILTER_PRESETS[filter.preset].css];
  if (filter.brightness !== 1) parts.push(`brightness(${fmt(filter.brightness)})`);
  if (filter.contrast !== 1) parts.push(`contrast(${fmt(filter.contrast)})`);
  if (filter.saturation !== 1) parts.push(`saturate(${fmt(filter.saturation)})`);
  return parts.filter(Boolean).join(" ");
}

/** Lo que dura una transición, en cuadros (medio segundo). */
export const TRANSITION_FRAMES = Math.round(0.5 * EDIT_FPS);

/** Cómo entra una escena: lo que eligió el operador o, si no, el destello de siempre. */
export const sceneTransition = (scene: EditPlanScene, index: number): EditTransition =>
  index === 0 ? "cut" : (scene.transition ?? "flash");

/** Las que necesitan ver la escena anterior debajo mientras entra la nueva. */
const OVERLAPS: ReadonlySet<EditTransition> = new Set(["fade", "slide", "zoom"]);

/**
 * Cuántos cuadros sigue cada escena después de su final, debajo de la que entra con fundido,
 * deslizar o zoom. Así nada cambia de lugar: la escena nueva empieza donde siempre.
 */
export function sceneTails(plan: Pick<EditPlan, "scenes">): number[] {
  return plan.scenes.map((_, i) => {
    const next = plan.scenes[i + 1];
    return next && OVERLAPS.has(sceneTransition(next, i + 1)) ? TRANSITION_FRAMES : 0;
  });
}

/** Cuánto se baja la música mientras habla la voz (35 % de su volumen). */
export const DUCK_LEVEL = 0.35;
/** La rampa para bajarla y subirla, en cuadros. */
const DUCK_RAMP = 10;

/** Los tramos del video (en cuadros) en que habla la voz: las escenas con relato. */
export function speechWindows(plan: Pick<EditPlan, "scenes">): [number, number][] {
  const windows: [number, number][] = [];
  let at = 0;
  for (const scene of plan.scenes) {
    const frames = Math.max(1, Math.round(scene.seconds * EDIT_FPS));
    if (scene.say.trim()) {
      const last = windows.at(-1);
      if (last && last[1] === at) last[1] = at + frames;
      else windows.push([at, at + frames]);
    }
    at += frames;
  }
  return windows;
}

/** El factor de la música en un cuadro: 1 sin voz, `DUCK_LEVEL` con voz y una rampa entre medio. */
export function duckFactor(windows: readonly [number, number][], frame: number): number {
  let cover = 0;
  for (const [start, end] of windows) {
    const into = Math.min(frame - (start - DUCK_RAMP), end + DUCK_RAMP - frame) / DUCK_RAMP;
    cover = Math.max(cover, Math.min(1, Math.max(0, into)));
  }
  return 1 - (1 - DUCK_LEVEL) * cover;
}

/** El volumen del sonido original de una escena (si se escucha). */
export const sceneVolume = (scene: Pick<EditPlanScene, "volume">) => scene.volume ?? 0.7;
