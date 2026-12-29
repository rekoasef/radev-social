"use client";

import {
  CENTER,
  checkEditPlan,
  checkEditVoice,
  deleteScene,
  duplicateScene,
  EDIT_FPS,
  type EditPlanScene,
  editSceneAt,
  editSceneStarts,
  editVoiceTexts,
  insertScene,
  MAX_SCENES,
  MIN_SCENE_SECONDS,
  moveScene,
  nearestFrame,
  sceneSpan,
  splitScene,
  trimScene,
  voiceMatchesPlan,
} from "@radev/video";
import type { PlayerRef } from "@remotion/player";
import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { restoreEditPlanAction, saveEditPlanAction } from "@/app/(panel)/(studio)/edits/actions";
import type { EditCutView } from "@/lib/edit-cut";
import type { BrandColor } from "./color-panel";
import { AiPanel, ExportButton, VersionsPanel, VoicePanel } from "./edit-panels";
import { EditPlayer } from "./edit-player";
import { EditWorkspace } from "./edit-workspace";
import {
  clock,
  type Editor,
  type EditorMessage,
  type Plan,
  VOICE_LINE,
  type VoiceState,
} from "./editor-model";
import { useWide } from "./use-editor-hooks";
import { useHistory } from "./use-history";

// The editor (ADR 0037): the plan in memory with undo and redo, saved as a new version with
// «Guardar». On a computer it is a workspace like CapCut's (edit-workspace); on a phone, the cut
// playing, each scene as a card and «Pedirle a la IA».

const newId = () => crypto.randomUUID().slice(0, 8);

const replaceScene = (plan: Plan, index: number, scene: EditPlanScene): Plan => ({
  ...plan,
  scenes: plan.scenes.map((s, i) => (i === index ? scene : s)),
});

/** What is saved: the plan without empty texts (they would not pass the schema). */
const forSaving = (plan: Plan): Plan => ({
  ...plan,
  scenes: plan.scenes.map((s) => ({
    ...s,
    texts: s.texts?.filter((t) => t.text.trim() !== ""),
  })),
});

export function EditCut({
  editId,
  name,
  cut,
  brandColor = null,
}: {
  editId: string;
  name: string;
  cut: EditCutView;
  brandColor?: BrandColor | null;
}) {
  const history = useHistory<Plan>(cut.plan);
  const plan = history.present;
  const [saved, setSaved] = useState({ version: cut.planVersion, plan: cut.plan });
  const dirty = plan !== saved.plan;

  // A new version came from the server (the AI, another tab or «Volver a esta») and there is
  // nothing unsaved here: start from it. Not an older one: right after saving, the page still has
  // the version before, and going back to it lost what was done next and the undo.
  if (cut.planVersion > saved.version && !dirty) {
    setSaved({ version: cut.planVersion, plan: cut.plan });
    history.reset(cut.plan);
  }

  const wide = useWide();
  const playerRef = useRef<PlayerRef>(null);
  const [selectedId, setSelectedId] = useState<string | null>(plan.scenes[0]?.id ?? null);
  const [selectedTextId, setSelectedTextId] = useState<string | null>(null);
  const [message, setMessage] = useState<EditorMessage>(null);
  const [saving, startSaving] = useTransition();
  const trimOrigin = useRef<{ key: string; scene: EditPlanScene } | null>(null);

  const index = Math.max(
    0,
    plan.scenes.findIndex((s) => s.id === selectedId),
  );
  const scene = plan.scenes[index];
  const starts = editSceneStarts(plan);
  const total = plan.scenes.reduce((sum, s) => sum + s.seconds, 0);
  const voiceSource = cut.context.voice;
  const problems = useMemo(
    () => [...checkEditPlan(plan, cut.context), ...checkEditVoice(plan, cut.voice, voiceSource)],
    [plan, cut.context, cut.voice, voiceSource],
  );
  const [colorOff, setColorOff] = useState(false);
  const player = useMemo(
    () => ({
      ...cut.player,
      plan: {
        scenes: plan.scenes,
        end: plan.end,
        music: plan.music,
        audio: plan.audio,
        captions: plan.captions,
        color: colorOff ? null : plan.color,
      },
    }),
    [cut.player, plan, colorOff],
  );
  const voiceState: VoiceState =
    voiceSource === "none"
      ? "none"
      : !cut.voice
        ? "missing"
        : voiceMatchesPlan(plan, cut.voice)
          ? "ready"
          : "stale";
  const assetSeconds = (s: EditPlanScene) => cut.assets[s.asset]?.seconds ?? null;
  const seek = (frame: number) => playerRef.current?.seekTo(Math.max(0, frame));
  const frameNow = () => playerRef.current?.getCurrentFrame() ?? 0;

  const save = () =>
    startSaving(async () => {
      const result = await saveEditPlanAction({
        editId,
        baseVersion: saved.version,
        plan: forSaving(plan),
      });
      if (!result.ok) {
        setMessage({ tone: "error", text: result.message });
        return;
      }
      setSaved({ version: result.version, plan });
      setMessage({ tone: "ok", text: `Guardado como versión ${result.version}.` });
    });

  const restore = (version: number) =>
    startSaving(async () => {
      const result = await restoreEditPlanAction({ editId, baseVersion: saved.version, version });
      setMessage(
        result.ok
          ? {
              tone: "ok",
              text: `Volviste a la versión ${version} (guardada como ${result.version}).`,
            }
          : { tone: "error", text: result.message },
      );
    });

  const selectScene = (id: string, frame?: number) => {
    setSelectedId(id);
    setSelectedTextId(null);
    if (frame !== undefined) return seek(frame);
    // A click on a scene jumps to its start only if the playhead is somewhere else.
    const i = plan.scenes.findIndex((s) => s.id === id);
    if (i >= 0 && editSceneAt(plan, frameNow()).index !== i) seek(starts[i] ?? 0);
  };

  const selectText = (sceneId: string, textId: string | null, frame?: number) => {
    setSelectedId(sceneId);
    setSelectedTextId(textId);
    if (frame !== undefined) seek(frame);
    else if (textId) {
      const i = plan.scenes.findIndex((s) => s.id === sceneId);
      const text = plan.scenes[i]?.texts?.find((t) => t.id === textId);
      if (text) seek((starts[i] ?? 0) + Math.round(text.from * EDIT_FPS) + 6);
    }
  };

  const changeScene = (next: (s: EditPlanScene) => EditPlanScene, merge?: string) =>
    history.apply((p) => {
      const current = p.scenes[index];
      return current ? replaceScene(p, index, next(current)) : p;
    }, merge);

  /** Splits the scene under the playhead (CapCut's way), if it is not at its edges. */
  const split = () => {
    const at = editSceneAt(plan, frameNow());
    const target = plan.scenes[at.index];
    if (
      !target ||
      plan.scenes.length >= MAX_SCENES ||
      at.seconds < MIN_SCENE_SECONDS ||
      target.seconds - at.seconds < MIN_SCENE_SECONDS
    ) {
      setMessage({
        tone: "error",
        text: "Para dividir, poné el cursor dentro de una escena, a más de medio segundo de sus bordes.",
      });
      return;
    }
    setMessage(null);
    setSelectedId(target.id ?? null);
    setSelectedTextId(null);
    history.apply((p) => splitScene(p, at.index, at.seconds, newId));
  };

  const removeSelected = () => {
    if (selectedTextId) {
      const textId = selectedTextId;
      changeScene((s) => ({ ...s, texts: (s.texts ?? []).filter((t) => t.id !== textId) }));
      setSelectedTextId(null);
      return;
    }
    if (plan.scenes.length <= 1) return;
    history.apply((p) => deleteScene(p, index));
    setSelectedId(plan.scenes[index + 1]?.id ?? plan.scenes[index - 1]?.id ?? null);
  };

  const addText = () => {
    // The text goes in the scene under the playhead, from that second.
    const at = editSceneAt(plan, frameNow());
    const target = plan.scenes[at.index];
    if (!target || (target.texts ?? []).length >= 8) return;
    const id = newId();
    const from = Math.max(0, Math.min(at.seconds, target.seconds - 0.5));
    history.apply((p) =>
      replaceScene(p, at.index, {
        ...target,
        texts: [
          ...(target.texts ?? []),
          {
            id,
            text: "Texto",
            style: "label",
            ...CENTER,
            from: Math.round(from * 10) / 10,
            until: null,
          },
        ],
      }),
    );
    setSelectedId(target.id ?? null);
    setSelectedTextId(id);
  };

  const doubtOf = (s: EditPlanScene) => (s.id ? cut.doubts[s.id] : undefined);
  const staleCheck = cut.checkedVersion !== null && cut.checkedVersion !== saved.version;

  const editor: Editor = {
    editId,
    name,
    cut,
    plan,
    index,
    scene,
    selectedTextId,
    starts,
    total,
    problems,
    dirty,
    saving,
    savedVersion: saved.version,
    message,
    voiceState,
    player,
    playerRef,
    colorOff,
    setColorOff,
    brandColor,
    canUndo: history.canUndo,
    canRedo: history.canRedo,
    staleCheck,
    doubtOf,
    apply: history.apply,
    changeScene,
    selectScene,
    selectText,
    seek,
    split,
    duplicate: () => {
      if (plan.scenes.length >= MAX_SCENES) return;
      history.apply((p) => duplicateScene(p, index, newId));
    },
    removeSelected,
    moveBy: (delta) => history.apply((p) => moveScene(p, index, index + delta)),
    move: (from, to) => {
      history.apply((p) => moveScene(p, from, to));
      setSelectedId(plan.scenes[from]?.id ?? null);
      setSelectedTextId(null);
    },
    trim: (i, edge, delta, key) => {
      const current = plan.scenes[i];
      if (!current) return;
      if (trimOrigin.current?.key !== key) trimOrigin.current = { key, scene: current };
      const origin = trimOrigin.current.scene;
      history.apply(
        (p) => replaceScene(p, i, trimScene(origin, edge, delta, assetSeconds(origin))),
        key,
      );
      setSelectedId(current.id ?? null);
      setSelectedTextId(null);
    },
    insert: (ref, at) => {
      const asset = cut.assets[ref];
      if (!asset || plan.scenes.length >= MAX_SCENES) return;
      const id = newId();
      history.apply((p) => insertScene(p, at, asset, () => id));
      setSelectedId(id);
      setSelectedTextId(null);
      seek(starts[Math.min(at, plan.scenes.length)] ?? Math.round(total * EDIT_FPS));
    },
    addText,
    undo: history.undo,
    redo: history.redo,
    save,
    restore,
  };

  // Keys, like CapCut: Ctrl+Z / Ctrl+Shift+Z (or Ctrl+Y), Ctrl+S, Ctrl+B splits, Supr deletes,
  // Space plays and ← → move a frame (with Shift, a second). Inside a field, the field's own keys.
  const keys = useRef(editor);
  useEffect(() => {
    keys.current = editor;
  });
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const e = keys.current;
      const key = event.key.toLowerCase();
      const ctrl = event.ctrlKey || event.metaKey;
      if (ctrl && key === "s") {
        event.preventDefault();
        if (e.dirty && !e.saving) e.save();
        return;
      }
      const target = event.target as HTMLElement | null;
      if (target?.closest("input, textarea, select, [contenteditable]")) return;
      if (ctrl && key === "z" && !event.shiftKey) {
        event.preventDefault();
        e.undo();
      } else if (ctrl && ((key === "z" && event.shiftKey) || key === "y")) {
        event.preventDefault();
        e.redo();
      } else if (ctrl && key === "b") {
        event.preventDefault();
        e.split();
      } else if (ctrl) {
        return;
      } else if (key === "delete" || key === "backspace") {
        event.preventDefault();
        e.removeSelected();
      } else if (key === " ") {
        event.preventDefault();
        e.playerRef.current?.toggle();
      } else if (key === "arrowleft" || key === "arrowright") {
        event.preventDefault();
        const step = (event.shiftKey ? EDIT_FPS : 1) * (key === "arrowleft" ? -1 : 1);
        const last = Math.round(e.total * EDIT_FPS) - 1;
        e.playerRef.current?.pause();
        e.seek(Math.min(last, (e.playerRef.current?.getCurrentFrame() ?? 0) + step));
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // Leaving with unsaved changes asks first.
  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  if (wide === null) return <div className="h-96" aria-busy />;
  if (wide) return <EditWorkspace editor={editor} />;
  return <EditPhone editor={editor} />;
}

/** On a phone: watch the cut, read each scene, ask the AI, make the voice and export. */
function EditPhone({ editor }: { editor: Editor }) {
  const { plan, cut, dirty, problems } = editor;
  return (
    <div className="flex flex-col gap-6">
      <EditPlayer props={editor.player} playerRef={editor.playerRef} />
      <p className="text-sm text-ink-dim">
        {plan.scenes.length} escenas · <span className="timecode">{clock(editor.total)}</span> ·
        versión {editor.savedVersion}. {VOICE_LINE[cut.context.voice][editor.voiceState]}
      </p>
      <div className="flex flex-wrap items-center gap-3">
        <ExportButton editId={editor.editId} dirty={dirty} problems={problems.length} />
        <span className="text-sm text-ink-dim">Para editar a mano, abrilo en la compu.</span>
      </div>
      {problems.length > 0 && (
        <div role="status" className="rounded-md border border-tally-amber p-3 text-sm">
          <p className="text-tally-amber">Para poder exportar, falta resolver:</p>
          <ul className="mt-1 list-disc pl-5 text-ink">
            {problems.map((problem) => (
              <li key={problem}>{problem}</li>
            ))}
          </ul>
        </div>
      )}
      <SceneList editor={editor} />
      {plan.end && (
        <p className="text-sm text-ink">
          Placa final: «{plan.end.title}»{plan.end.cta ? ` · ${plan.end.cta}` : ""}
        </p>
      )}
      <VoicePanel
        editId={editor.editId}
        source={cut.context.voice}
        state={editor.voiceState}
        characters={editVoiceTexts(plan).join(" ").length}
        dirty={dirty}
      />
      <AiPanel editor={editor} />
      <VersionsPanel editor={editor} />
    </div>
  );
}

/** Each scene as a card: on a phone it is the whole editor. */
function SceneList({ editor }: { editor: Editor }) {
  const { plan, cut, starts } = editor;
  return (
    <ol className="flex flex-col gap-3">
      {plan.scenes.map((scene, i) => {
        const asset = cut.assets[scene.asset];
        const thumb = nearestFrame(asset?.frames ?? [], scene.from + 0.5);
        const doubt = editor.doubtOf(scene);
        const texts = (scene.texts ?? []).map((t) => t.text);
        return (
          <li
            key={scene.id ?? i}
            className={`flex gap-3 rounded-md border bg-panel p-3 ${doubt ? "border-tally-amber" : "border-bezel"}`}
          >
            <button
              type="button"
              onClick={() => editor.seek(starts[i] ?? 0)}
              className="shrink-0 self-start overflow-hidden rounded-sm border border-bezel"
              aria-label={`Ver la escena ${i + 1}`}
            >
              {thumb ? (
                // biome-ignore lint/performance/noImgElement: a private file served with the session
                <img src={thumb.url} alt="" className="h-24 w-24 object-cover" />
              ) : (
                <span className="flex h-24 w-24 items-center justify-center text-xs text-ink-dim">
                  {scene.asset}
                </span>
              )}
            </button>
            <div className="flex min-w-0 flex-col gap-1 text-sm">
              <p className="plate-text text-ink-dim">
                Escena {i + 1} · {scene.asset} ·{" "}
                {asset?.kind === "video"
                  ? `del ${clock(scene.from)} al ${clock(scene.from + sceneSpan(scene))}`
                  : clock(scene.seconds)}
              </p>
              {scene.say && <p className="text-ink">«{scene.say}»</p>}
              {texts.length > 0 && <p className="text-ink-dim">En pantalla: {texts.join(" · ")}</p>}
              <p className="text-ink-dim">{scene.why}</p>
              {doubt && (
                <p className="text-tally-amber">
                  Duda del control: {doubt.problem} (se ve: {doubt.seen})
                </p>
              )}
            </div>
          </li>
        );
      })}
    </ol>
  );
}
