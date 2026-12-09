"use client";

import {
  CENTER,
  captionsOf,
  checkEditPlan,
  checkEditVoice,
  deleteScene,
  duplicateScene,
  EDIT_FPS,
  type EditPlanDoc,
  type EditPlanScene,
  editSceneAt,
  editSceneStarts,
  editVoiceTexts,
  MIN_SCENE_SECONDS,
  moveScene,
  nearestFrame,
  sceneSpan,
  setSceneSpeed,
  slideScene,
  splitScene,
  trimScene,
  voiceMatchesPlan,
} from "@radev/video";
import type { PlayerRef } from "@remotion/player";
import {
  type PointerEvent,
  useActionState,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  useTransition,
} from "react";
import {
  askAiAction,
  type EditActionState,
  exportEditAction,
  makeVoiceAction,
  restoreEditPlanAction,
  saveEditPlanAction,
} from "@/app/(panel)/edits/actions";
import type { EditCutView } from "@/lib/edit-cut";
import { EditInspector } from "./edit-inspector";
import { EditPlayer } from "./edit-player";
import { clock, EditTimeline } from "./edit-timeline";
import { useHistory } from "./use-history";

// The editor (ADR 0037, E4): the cut playing live, a timeline to order, trim, split, duplicate and
// delete scenes, the selected scene's settings and its texts (dragged on the video). Undo and redo
// in memory; «Guardar» keeps a new version of the plan. On a phone: watch, read and ask the AI.

const idle: EditActionState = { status: "idle" };
const newId = () => crypto.randomUUID().slice(0, 8);

type Plan = EditPlanDoc;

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

export function EditCut({ editId, cut }: { editId: string; cut: EditCutView }) {
  const history = useHistory<Plan>(cut.plan);
  const plan = history.present;
  const [saved, setSaved] = useState({ version: cut.planVersion, plan: cut.plan });
  const dirty = plan !== saved.plan;

  // A new version came from the server (the AI, another tab or «Volver a esta versión») and there
  // is nothing unsaved here: start from it.
  if (cut.planVersion !== saved.version && !dirty) {
    setSaved({ version: cut.planVersion, plan: cut.plan });
    history.reset(cut.plan);
  }

  const playerRef = useRef<PlayerRef>(null);
  const [selectedId, setSelectedId] = useState<string | null>(plan.scenes[0]?.id ?? null);
  const [selectedTextId, setSelectedTextId] = useState<string | null>(null);
  const [message, setMessage] = useState<{ tone: "ok" | "error"; text: string } | null>(null);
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
  const player = useMemo(
    () => ({
      ...cut.player,
      plan: {
        scenes: plan.scenes,
        end: plan.end,
        music: plan.music,
        audio: plan.audio,
        captions: plan.captions,
      },
    }),
    [cut.player, plan],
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

  // Ctrl+Z, Ctrl+Shift+Z (or Ctrl+Y) and Ctrl+S; inside a field, its own undo wins.
  const keys = useRef({ undo: history.undo, redo: history.redo, save, dirty, saving });
  useEffect(() => {
    keys.current = { undo: history.undo, redo: history.redo, save, dirty, saving };
  });
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey)) return;
      const key = event.key.toLowerCase();
      if (key === "s") {
        event.preventDefault();
        if (keys.current.dirty && !keys.current.saving) keys.current.save();
        return;
      }
      const target = event.target as HTMLElement | null;
      if (target?.closest("input, textarea, select, [contenteditable]")) return;
      if (key === "z" && !event.shiftKey) {
        event.preventDefault();
        keys.current.undo();
      } else if ((key === "z" && event.shiftKey) || key === "y") {
        event.preventDefault();
        keys.current.redo();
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

  const selectScene = (id: string, frame: number) => {
    setSelectedId(id);
    setSelectedTextId(null);
    seek(frame);
  };

  const changeScene = (next: (s: EditPlanScene) => EditPlanScene, merge?: string) =>
    history.apply((p) => {
      const current = p.scenes[index];
      return current ? replaceScene(p, index, next(current)) : p;
    }, merge);

  /** Splits the selected scene at the playhead, if it is inside it (and not at its edges). */
  const split = () => {
    if (!scene) return;
    const at = editSceneAt(plan, frameNow());
    if (
      at.index !== index ||
      at.seconds < MIN_SCENE_SECONDS ||
      scene.seconds - at.seconds < MIN_SCENE_SECONDS
    ) {
      setMessage({
        tone: "error",
        text: "Para dividir, poné el cursor rojo dentro de esta escena, a más de medio segundo de sus bordes.",
      });
      return;
    }
    setMessage(null);
    history.apply((p) => splitScene(p, index, at.seconds, newId));
  };

  const doubtOf = (s: EditPlanScene) => (s.id ? cut.doubts[s.id] : undefined);
  const staleCheck = cut.checkedVersion !== null && cut.checkedVersion !== saved.version;
  const doubts = plan.scenes.filter(doubtOf).length;

  return (
    <div className="flex flex-col gap-6">
      <div className="grid gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
        <div className="flex flex-col gap-3 lg:sticky lg:top-4 lg:self-start">
          <EditPlayer
            props={player}
            playerRef={playerRef}
            overlay={
              scene && selectedTextId ? (
                <TextHandle
                  scene={scene}
                  textId={selectedTextId}
                  onMove={(x, y) =>
                    changeScene(
                      (s) => ({
                        ...s,
                        texts: (s.texts ?? []).map((t) =>
                          t.id === selectedTextId ? { ...t, x, y } : t,
                        ),
                      }),
                      `move-${selectedTextId}`,
                    )
                  }
                />
              ) : null
            }
          />
          <p className="text-sm text-ink-dim">
            {plan.scenes.length} escenas · {clock(total)} · versión {saved.version}
            {dirty ? " · cambios sin guardar" : ""}. {VOICE_LINE[voiceSource][voiceState]}
          </p>
          <div className="hidden flex-wrap items-center gap-2 lg:flex">
            <button
              type="button"
              className="console-button console-button-primary"
              onClick={save}
              disabled={!dirty || saving}
            >
              {saving ? "Guardando…" : dirty ? "Guardar" : "Guardado"}
            </button>
            <button
              type="button"
              className="console-button"
              onClick={history.undo}
              disabled={!history.canUndo}
              title="Ctrl+Z"
            >
              Deshacer
            </button>
            <button
              type="button"
              className="console-button"
              onClick={history.redo}
              disabled={!history.canRedo}
              title="Ctrl+Shift+Z"
            >
              Rehacer
            </button>
          </div>
          {message && (
            <p
              role={message.tone === "error" ? "alert" : "status"}
              className={`text-sm ${message.tone === "error" ? "text-tally-red" : "text-tally-green"}`}
            >
              {message.text}
            </p>
          )}
          <ExportPanel editId={editId} dirty={dirty} problems={problems.length} />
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
        </div>

        <div className="flex flex-col gap-5">
          <p className="text-sm text-ink">{plan.idea}</p>
          {plan.request && <p className="text-sm text-ink-dim">Le pediste: «{plan.request}»</p>}
          <p
            role="status"
            className={`text-sm ${cut.checkedVersion === null ? "text-ink-dim" : doubts ? "text-tally-amber" : "text-tally-green"}`}
          >
            {cut.checkedVersion === null
              ? "El control no se pudo hacer en este corte: mirá cada escena con atención."
              : doubts === 0
                ? `El control miró cada escena${staleCheck ? ` de la versión ${cut.checkedVersion}` : ""} y no encontró problemas.`
                : `El control tiene dudas en ${doubts} ${doubts === 1 ? "escena" : "escenas"}${staleCheck ? ` (lo miró en la versión ${cut.checkedVersion}; si ya lo arreglaste, ignoralo)` : ""}: están marcadas.`}
          </p>

          {scene && (
            <div className="hidden lg:block">
              <EditInspector
                key={scene.id}
                index={index}
                scene={scene}
                asset={cut.assets[scene.asset]}
                format={cut.player.format}
                voice={cut.context.voice}
                doubt={doubtOf(scene)}
                doubtVersion={staleCheck ? cut.checkedVersion : null}
                selectedTextId={selectedTextId}
                actions={{
                  moveBefore:
                    index > 0 ? () => history.apply((p) => moveScene(p, index, index - 1)) : null,
                  moveAfter:
                    index < plan.scenes.length - 1
                      ? () => history.apply((p) => moveScene(p, index, index + 1))
                      : null,
                  split,
                  duplicate: () => history.apply((p) => duplicateScene(p, index, newId)),
                  remove:
                    plan.scenes.length > 1
                      ? () => {
                          history.apply((p) => deleteScene(p, index));
                          setSelectedId(
                            plan.scenes[index + 1]?.id ?? plan.scenes[index - 1]?.id ?? null,
                          );
                          setSelectedTextId(null);
                        }
                      : null,
                }}
                onChange={changeScene}
                onLength={(seconds) =>
                  changeScene((s) => trimScene(s, "end", seconds - s.seconds, assetSeconds(s)))
                }
                onStart={(from) => changeScene((s) => slideScene(s, from, assetSeconds(s)))}
                onSpeed={(speed) => changeScene((s) => setSceneSpeed(s, speed))}
                onFilterToAll={() =>
                  history.apply((p) => ({
                    ...p,
                    scenes: p.scenes.map((s) => ({ ...s, filter: scene.filter })),
                  }))
                }
                onSelectText={(textId) => {
                  setSelectedTextId(textId);
                  const text = scene.texts?.find((t) => t.id === textId);
                  if (text) seek((starts[index] ?? 0) + Math.round(text.from * EDIT_FPS) + 6);
                }}
                onAddText={() => {
                  const id = newId();
                  const at = editSceneAt(plan, frameNow());
                  const from = at.index === index ? Math.min(at.seconds, scene.seconds - 0.5) : 0;
                  changeScene((s) => ({
                    ...s,
                    texts: [
                      ...(s.texts ?? []),
                      { id, text: "Texto", style: "label", ...CENTER, from, until: null },
                    ],
                  }));
                  setSelectedTextId(id);
                }}
              />
            </div>
          )}

          <SceneList cut={cut} plan={plan} seek={seek} doubtOf={doubtOf} />
        </div>
      </div>

      <div className="hidden lg:block">
        <EditTimeline
          scenes={plan.scenes}
          assets={cut.assets}
          doubts={cut.doubts}
          selectedId={scene?.id ?? null}
          selectedTextId={selectedTextId}
          playerRef={playerRef}
          onSelectScene={selectScene}
          onSelectText={(sceneId, textId, frame) => {
            setSelectedId(sceneId);
            setSelectedTextId(textId);
            seek(frame);
          }}
          onMove={(from, to) => {
            history.apply((p) => moveScene(p, from, to));
            setSelectedId(plan.scenes[from]?.id ?? null);
          }}
          onTrim={(i, edge, delta, key) => {
            const current = plan.scenes[i];
            if (!current) return;
            if (trimOrigin.current?.key !== key) trimOrigin.current = { key, scene: current };
            const origin = trimOrigin.current.scene;
            history.apply(
              (p) => replaceScene(p, i, trimScene(origin, edge, delta, assetSeconds(origin))),
              key,
            );
            setSelectedId(current.id ?? null);
          }}
        />
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <div className="flex flex-col gap-4">
          <div className="hidden lg:block">
            <EndCard
              end={plan.end}
              onChange={(end, merge) => history.apply((p) => ({ ...p, end }), merge)}
            />
          </div>
          {plan.end && (
            <p className="text-sm text-ink lg:hidden">
              Placa final: «{plan.end.title}»{plan.end.cta ? ` · ${plan.end.cta}` : ""}
            </p>
          )}
          <div className="hidden lg:block">
            <AudioPanel
              plan={plan}
              hasMusic={cut.player.music !== null}
              voice={cut.context.voice}
              onChange={(next, merge) => history.apply(next, merge)}
            />
          </div>
          {voiceSource !== "none" && (
            <div className="hidden lg:block">
              <CaptionsPanel
                plan={plan}
                format={cut.player.format}
                voice={voiceSource}
                onChange={(next, merge) => history.apply(next, merge)}
              />
            </div>
          )}
          <List title="La IA te pregunta" items={plan.questions} />
          <List title="Lo que pediste y no aparece en el material" items={plan.missing} />
          <List title="Lo que dejó afuera" items={plan.discarded} />
        </div>
        <div className="flex flex-col gap-4">
          <VoicePanel
            editId={editId}
            source={voiceSource}
            state={voiceState}
            characters={editVoiceTexts(plan).join(" ").length}
            dirty={dirty}
          />
          <AskAi editId={editId} dirty={dirty} />
          <Versions
            versions={cut.versions}
            current={saved.version}
            disabled={saving || dirty}
            onRestore={restore}
          />
        </div>
      </div>
    </div>
  );
}

/** The selected text's handle on the video: drag it to move the text. */
function TextHandle({
  scene,
  textId,
  onMove,
}: {
  scene: EditPlanScene;
  textId: string;
  onMove: (x: number, y: number) => void;
}) {
  const text = scene.texts?.find((t) => t.id === textId);
  const dragging = useRef(false);
  if (!text) return null;
  const move = (event: PointerEvent<HTMLButtonElement>) => {
    if (!dragging.current) return;
    const box = event.currentTarget.parentElement?.getBoundingClientRect();
    if (!box) return;
    const clamp = (n: number) => Math.round(Math.min(1, Math.max(0, n)) * 1000) / 1000;
    onMove(
      clamp((event.clientX - box.left) / box.width),
      clamp((event.clientY - box.top) / box.height),
    );
  };
  return (
    <button
      type="button"
      aria-label={`Mover «${text.text}»`}
      className="pointer-events-auto absolute size-5 -translate-x-1/2 -translate-y-1/2 cursor-move rounded-sm border-2 border-black bg-white shadow-lg"
      style={{ left: `${text.x * 100}%`, top: `${text.y * 100}%` }}
      onPointerDown={(event) => {
        event.preventDefault();
        event.currentTarget.setPointerCapture(event.pointerId);
        dragging.current = true;
      }}
      onPointerMove={move}
      onPointerUp={() => {
        dragging.current = false;
      }}
      onPointerCancel={() => {
        dragging.current = false;
      }}
    />
  );
}

/** Each scene as a card: on a phone it is the whole editor; on the PC, a summary to jump around. */
function SceneList({
  cut,
  plan,
  seek,
  doubtOf,
}: {
  cut: EditCutView;
  plan: Plan;
  seek: (frame: number) => void;
  doubtOf: (scene: EditPlanScene) => { seen: string; problem: string } | undefined;
}) {
  const starts = editSceneStarts(plan);
  return (
    <ol className="flex flex-col gap-3 lg:hidden">
      {plan.scenes.map((scene, i) => {
        const asset = cut.assets[scene.asset];
        const thumb = nearestFrame(asset?.frames ?? [], scene.from + 0.5);
        const doubt = doubtOf(scene);
        const texts = (scene.texts ?? []).map((t) => t.text);
        return (
          <li
            key={scene.id ?? i}
            className={`flex gap-3 rounded-md border bg-panel p-3 ${doubt ? "border-tally-amber" : "border-bezel"}`}
          >
            <button
              type="button"
              onClick={() => seek(starts[i] ?? 0)}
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

function EndCard({
  end,
  onChange,
}: {
  end: Plan["end"];
  onChange: (end: Plan["end"], merge?: string) => void;
}) {
  const titleId = useId();
  const ctaId = useId();
  return (
    <fieldset className="flex flex-col gap-2 rounded-md border border-bezel p-3">
      <legend className="plate-text px-1 text-ink-dim">Placa final</legend>
      <label className="flex items-center gap-2 text-sm text-ink">
        <input
          type="checkbox"
          checked={end !== null}
          onChange={(e) => onChange(e.currentTarget.checked ? { title: "", cta: "" } : null)}
        />
        Cerrar con una placa (título, botón y logo) sobre la última escena
      </label>
      {end && (
        <>
          <label htmlFor={titleId} className="text-sm text-ink-dim">
            Título
          </label>
          <input
            id={titleId}
            type="text"
            lang="es"
            maxLength={50}
            value={end.title}
            onChange={(e) => onChange({ ...end, title: e.currentTarget.value }, "end-title")}
            className="console-field"
          />
          <label htmlFor={ctaId} className="text-sm text-ink-dim">
            Botón
          </label>
          <input
            id={ctaId}
            type="text"
            lang="es"
            maxLength={40}
            value={end.cta}
            onChange={(e) => onChange({ ...end, cta: e.currentTarget.value }, "end-cta")}
            className="console-field"
          />
        </>
      )}
    </fieldset>
  );
}

/** The whole video's audio: the music's volume and whether it goes down when the voice speaks. */
function AudioPanel({
  plan,
  hasMusic,
  voice,
  onChange,
}: {
  plan: Plan;
  hasMusic: boolean;
  voice: EditCutView["context"]["voice"];
  onChange: (next: (plan: Plan) => Plan, merge?: string) => void;
}) {
  const volumeId = useId();
  const voiceId = useId();
  const duck = plan.audio?.duck ?? true;
  return (
    <fieldset className="flex flex-col gap-2 rounded-md border border-bezel p-3">
      <legend className="plate-text px-1 text-ink-dim">Audio</legend>
      {hasMusic ? (
        <div className="flex items-center gap-3 text-sm">
          <label htmlFor={volumeId} className="w-40 shrink-0 text-ink-dim">
            Volumen de la música
          </label>
          <input
            id={volumeId}
            type="range"
            min={0}
            max={100}
            value={Math.round(plan.music.volume * 100)}
            onChange={(e) => {
              const volume = Number(e.currentTarget.value) / 100;
              onChange((p) => ({ ...p, music: { ...p.music, volume } }), "music-volume");
            }}
            className="w-full"
          />
        </div>
      ) : (
        <p className="text-sm text-ink-dim">
          No subiste música: el video final lleva una de fondo propia.
        </p>
      )}
      {voice !== "none" && (
        <div className="flex items-center gap-3 text-sm">
          <label htmlFor={voiceId} className="w-40 shrink-0 text-ink-dim">
            Volumen de la voz
          </label>
          <input
            id={voiceId}
            type="range"
            min={0}
            max={100}
            value={Math.round((plan.audio?.voice ?? 1) * 100)}
            onChange={(e) => {
              const level = Number(e.currentTarget.value) / 100;
              onChange(
                (p) => ({ ...p, audio: { duck: p.audio?.duck ?? true, voice: level } }),
                "voice-volume",
              );
            }}
            className="w-full"
          />
        </div>
      )}
      {voice !== "none" && (
        <label className="flex items-center gap-2 text-sm text-ink">
          <input
            type="checkbox"
            checked={duck}
            onChange={(e) => {
              const checked = e.currentTarget.checked;
              onChange((p) => ({ ...p, audio: { ...p.audio, duck: checked } }));
            }}
          />
          Bajar la música cuando habla la voz
        </label>
      )}
      <p className="text-xs text-ink-dim">El volumen de cada toma se elige en su escena.</p>
    </fieldset>
  );
}

/**
 * «Exportar» (E7): the worker renders the saved cut in high quality; then it is watched, approved
 * and downloaded. Waits for the changes to be saved and for what the checks find.
 */
function ExportPanel({
  editId,
  dirty,
  problems,
}: {
  editId: string;
  dirty: boolean;
  problems: number;
}) {
  const [state, action, pending] = useActionState(exportEditAction, idle);
  const blocked = dirty || problems > 0;
  return (
    <form action={action} className="flex flex-wrap items-center gap-3">
      <input type="hidden" name="editId" value={editId} />
      <button
        type="submit"
        className="console-button console-button-primary"
        disabled={pending || blocked}
      >
        {pending ? "Enviando…" : "Exportar"}
      </button>
      <p className="text-sm text-ink-dim">
        {dirty
          ? "Guardá tus cambios para exportar."
          : problems > 0
            ? "Para exportar, resolvé lo de abajo."
            : "Renderiza el video final en alta para mirarlo, aprobarlo y descargarlo."}
      </p>
      {state.status === "error" && (
        <p role="alert" className="w-full text-sm text-tally-red">
          {state.message}
        </p>
      )}
    </form>
  );
}

type VoiceState = "none" | "missing" | "stale" | "ready";

/** The line under the player: whether the voice plays. */
const VOICE_LINE: Record<EditCutView["context"]["voice"], Record<VoiceState, string>> = {
  elevenlabs: {
    none: "",
    missing: "Todavía sin voz: el relato está en cada escena.",
    stale: "Cambiaste el relato: la voz no suena hasta que la generes de nuevo.",
    ready: "Con voz y subtítulos.",
  },
  uploaded: {
    none: "",
    missing: "Con tu audio; los subtítulos, cuando prepares la voz.",
    stale: "",
    ready: "Con tu audio y subtítulos.",
  },
  none: { none: "Sin voz.", missing: "Sin voz.", stale: "Sin voz.", ready: "Sin voz." },
};

/**
 * «Generar voz» (E6): ElevenLabs reads the saved narration (paid) and the scenes where it does not
 * fit get longer by themselves. With the client's recording, «Preparar la voz» listens to it (free)
 * for the captions.
 */
function VoicePanel({
  editId,
  source,
  state,
  characters,
  dirty,
}: {
  editId: string;
  source: EditCutView["context"]["voice"];
  state: VoiceState;
  characters: number;
  dirty: boolean;
}) {
  const [result, action, pending] = useActionState(makeVoiceAction, idle);
  if (source === "none") return null;
  const own = source === "uploaded";
  const text = own
    ? state === "ready"
      ? "Tu audio ya está escuchado: los subtítulos salen de ahí."
      : "Tu audio ya suena. «Preparar la voz» lo escucha (gratis) para armar los subtítulos palabra por palabra."
    : state === "ready"
      ? "La voz está al día con el relato. Si cambiás lo que dice una escena, hay que generarla de nuevo."
      : state === "stale"
        ? `Cambiaste el relato después de generar la voz. Generarla de nuevo paga unos ${characters} caracteres de ElevenLabs.`
        : `Generar la voz paga unos ${characters} caracteres de ElevenLabs. Las escenas donde no entre el relato se alargan solas.`;
  const show = own ? state !== "ready" : state !== "ready" && characters > 0;
  return (
    <form action={action} className="flex flex-col gap-2 rounded-md border border-bezel p-3">
      <input type="hidden" name="editId" value={editId} />
      <h3 className="plate-text text-ink-dim">{own ? "Tu voz" : "La voz"}</h3>
      <p className="text-sm text-ink">{text}</p>
      {!own && characters === 0 && (
        <p className="text-sm text-tally-amber">Ninguna escena tiene relato todavía.</p>
      )}
      {show && dirty && (
        <p className="text-sm text-tally-amber">
          La voz sale de la última versión guardada: guardá antes tus cambios.
        </p>
      )}
      {show && (
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="submit"
            className="console-button console-button-primary"
            disabled={pending || dirty}
          >
            {pending ? "Enviando…" : own ? "Preparar la voz" : "Generar voz"}
          </button>
          {result.status === "error" && (
            <p role="alert" className="text-sm text-tally-red">
              {result.message}
            </p>
          )}
        </div>
      )}
    </form>
  );
}

/** Word-by-word captions: whether they show, how high and how big. */
function CaptionsPanel({
  plan,
  format,
  voice,
  onChange,
}: {
  plan: Plan;
  format: EditCutView["player"]["format"];
  voice: EditCutView["context"]["voice"];
  onChange: (next: (plan: Plan) => Plan, merge?: string) => void;
}) {
  const heightId = useId();
  const sizeId = useId();
  const captions = captionsOf(plan, format, voice);
  const set = (change: Partial<typeof captions>, merge?: string) =>
    onChange((p) => ({ ...p, captions: { ...captionsOf(p, format, voice), ...change } }), merge);
  return (
    <fieldset className="flex flex-col gap-2 rounded-md border border-bezel p-3">
      <legend className="plate-text px-1 text-ink-dim">Subtítulos</legend>
      <label className="flex items-center gap-2 text-sm text-ink">
        <input
          type="checkbox"
          checked={captions.show}
          onChange={(e) => set({ show: e.currentTarget.checked })}
        />
        Subtítulos palabra por palabra (la que se dice, en el color de la marca)
      </label>
      {captions.show && (
        <>
          <div className="flex items-center gap-3 text-sm">
            <label htmlFor={heightId} className="w-40 shrink-0 text-ink-dim">
              Altura
            </label>
            <input
              id={heightId}
              type="range"
              min={5}
              max={95}
              value={Math.round(captions.y * 100)}
              onChange={(e) => set({ y: Number(e.currentTarget.value) / 100 }, "captions-y")}
              className="w-full"
            />
          </div>
          <div className="flex items-center gap-3 text-sm">
            <label htmlFor={sizeId} className="w-40 shrink-0 text-ink-dim">
              Tamaño
            </label>
            <select
              id={sizeId}
              value={captions.size}
              onChange={(e) => set({ size: e.currentTarget.value as typeof captions.size })}
              className="console-field"
            >
              <option value="small">Chicos</option>
              <option value="medium">Medianos</option>
              <option value="large">Grandes</option>
            </select>
          </div>
        </>
      )}
      <p className="text-xs text-ink-dim">
        No se ven sobre la placa final. Salen de la voz: sin voz generada, no hay.
      </p>
    </fieldset>
  );
}

function Versions({
  versions,
  current,
  disabled,
  onRestore,
}: {
  versions: EditCutView["versions"];
  current: number;
  disabled: boolean;
  onRestore: (version: number) => void;
}) {
  if (versions.length < 2) return null;
  return (
    <details className="rounded-md border border-bezel p-3 text-sm">
      <summary className="plate-text cursor-pointer text-ink-dim">
        Versiones ({versions.length})
      </summary>
      {disabled && (
        <p className="mt-2 text-ink-dim">Guardá o deshacé tus cambios para volver a otra.</p>
      )}
      <ol className="mt-2 flex flex-col gap-1">
        {[...versions].reverse().map((v) => (
          <li key={v.version} className="flex items-center justify-between gap-3">
            <span className="text-ink">
              Versión {v.version} · {v.byHand ? "a mano" : "de la IA"} · {v.when}
            </span>
            {v.version === current ? (
              <span className="text-ink-dim">la actual</span>
            ) : (
              <button
                type="button"
                className="console-button"
                disabled={disabled}
                onClick={() => onRestore(v.version)}
              >
                Volver a esta
              </button>
            )}
          </li>
        ))}
      </ol>
    </details>
  );
}

function List({ title, items }: { title: string; items: readonly string[] }) {
  if (items.length === 0) return null;
  return (
    <div className="flex flex-col gap-1">
      <h3 className="plate-text text-ink-dim">{title}</h3>
      <ul className="flex list-disc flex-col gap-1 pl-5 text-sm text-ink">
        {items.map((item) => (
          <li key={item}>{item}</li>
        ))}
      </ul>
    </div>
  );
}

/** «Pedirle a la IA»: a note about what to change; the AI redoes the cut from the saved one. */
export function AskAi({ editId, dirty }: { editId: string; dirty: boolean }) {
  const [state, action, pending] = useActionState(askAiAction, idle);
  const noteId = useId();
  return (
    <form action={action} className="flex flex-col gap-2">
      <input type="hidden" name="editId" value={editId} />
      <label htmlFor={noteId} className="plate-text text-ink-dim">
        Pedirle cambios a la IA
      </label>
      <textarea
        id={noteId}
        name="note"
        rows={3}
        lang="es"
        required
        minLength={5}
        maxLength={500}
        placeholder="Ej.: más corto, que arranque con la fogata y sacá la escena 4."
        className="console-field w-full text-sm"
      />
      {dirty && (
        <p className="text-sm text-tally-amber">
          La IA parte de la última versión guardada: guardá antes tus cambios.
        </p>
      )}
      <div className="flex flex-wrap items-center gap-3">
        <button type="submit" className="console-button" disabled={pending || dirty}>
          {pending ? "Enviando…" : "Pedir el cambio"}
        </button>
        {state.status === "error" && (
          <p role="alert" className="text-sm text-tally-red">
            {state.message}
          </p>
        )}
      </div>
    </form>
  );
}
