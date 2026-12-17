import type { EditPlanDoc, EditPlanScene } from "@radev/video";
import type { EditVideoProps } from "@radev/video/render/edit";
import type { PlayerRef } from "@remotion/player";
import type { RefObject } from "react";
import type { EditCutView, EditDoubt } from "@/lib/edit-cut";
import type { BrandColor } from "./color-panel";

// What every part of the editor's screen reads and calls (ADR 0037): the plan being edited, what is
// selected and the actions, all from `EditCut`, so the workspace (PC) and the phone view share them.

export type Plan = EditPlanDoc;
export type VoiceState = "none" | "missing" | "stale" | "ready";
export type EditorMessage = { tone: "ok" | "error"; text: string } | null;

export type Editor = {
  editId: string;
  name: string;
  cut: EditCutView;
  plan: Plan;
  /** The selected scene (the first, if none). */
  index: number;
  scene: EditPlanScene | undefined;
  selectedTextId: string | null;
  /** Where each scene starts, in frames. */
  starts: number[];
  /** Seconds of the whole video. */
  total: number;
  problems: string[];
  dirty: boolean;
  saving: boolean;
  savedVersion: number;
  message: EditorMessage;
  voiceState: VoiceState;
  player: EditVideoProps;
  playerRef: RefObject<PlayerRef | null>;
  /** «Ver sin color» (K1): the player shows the footage as it was filmed. */
  colorOff: boolean;
  /** The edit's brand and the color its new edits start with (K3); null: without brand. */
  brandColor: BrandColor | null;
  setColorOff: (off: boolean) => void;
  canUndo: boolean;
  canRedo: boolean;
  /** The check looked at another version of the plan. */
  staleCheck: boolean;
  doubtOf: (scene: EditPlanScene) => EditDoubt | undefined;

  apply: (next: (plan: Plan) => Plan, merge?: string) => void;
  changeScene: (next: (scene: EditPlanScene) => EditPlanScene, merge?: string) => void;
  selectScene: (id: string, frame?: number) => void;
  /** A text of a scene (null: the scene itself). */
  selectText: (sceneId: string, textId: string | null, frame?: number) => void;
  seek: (frame: number) => void;
  split: () => void;
  duplicate: () => void;
  /** The selected text, or else the selected scene. */
  removeSelected: () => void;
  moveBy: (delta: -1 | 1) => void;
  move: (from: number, to: number) => void;
  /** `delta`: seconds since the drag started; `key` is the same for the whole drag. */
  trim: (index: number, edge: "start" | "end", delta: number, key: string) => void;
  /** A take or photo of the material as a new scene at `index`. */
  insert: (ref: string, index: number) => void;
  /** A new text where the playhead is. */
  addText: () => void;
  undo: () => void;
  redo: () => void;
  save: () => void;
  restore: (version: number) => void;
};

/** Seconds as `m:ss,s`. */
export const clock = (seconds: number) => {
  const m = Math.floor(seconds / 60);
  const s = (seconds - m * 60).toFixed(1).replace(".", ",");
  return `${m}:${s.padStart(4, "0")}`;
};

/** The line about the voice: whether it plays. */
export const VOICE_LINE: Record<EditCutView["context"]["voice"], Record<VoiceState, string>> = {
  elevenlabs: {
    none: "",
    missing: "Todavía sin voz",
    stale: "Cambiaste el relato: la voz no suena hasta generarla de nuevo",
    ready: "Con voz y subtítulos",
  },
  uploaded: {
    none: "",
    missing: "Con tu audio; subtítulos al preparar la voz",
    stale: "",
    ready: "Con tu audio y subtítulos",
  },
  none: { none: "Sin voz", missing: "Sin voz", stale: "Sin voz", ready: "Sin voz" },
};

/** Why the AI left a file out, by its short name (`discarded` says «v1: …»). */
export function discardedReasons(discarded: readonly string[]): Record<string, string> {
  const reasons: Record<string, string> = {};
  for (const line of discarded) {
    const match = /^\s*([a-z]+\d+)\s*[:—–-]\s*(.+)$/i.exec(line);
    if (match?.[1] && match[2]) reasons[match[1].toLowerCase()] = match[2].trim();
  }
  return reasons;
}
