"use client";

import {
  addBig,
  addSign,
  addStep,
  beatWord,
  CAMERA_BIG_MAX,
  CAMERA_BIG_WORDS,
  CAMERA_BIGS_MAX,
  CAMERA_CARD_MAX,
  CAMERA_LABELS_MAX,
  CAMERA_MOTION_LABELS,
  CAMERA_MOVEMENT_LABELS,
  CAMERA_MOVES_MAX,
  CAMERA_SIGN_MAX,
  CAMERA_STEP_MAX,
  CAMERA_STEPS_MAX,
  CAMERA_STYLE_LABELS,
  CAMERA_TEXT_MAX,
  CAMERA_TRANSITION_LABELS,
  CAMERA_TYPE_LABELS,
  type CameraFace,
  type CameraMotion,
  type CameraMovementChoice,
  type CameraPlanDoc,
  type CameraSoundMake,
  type CameraStyle,
  type CameraTransitionChoice,
  type CameraType,
  cameraCaptionsOf,
  cameraLookOf,
  cameraMotionSchema,
  cameraMovementChoiceSchema,
  cameraSoundOf,
  cameraStyleSchema,
  cameraTransitionChoiceSchema,
  cameraTypeSchema,
  checkCameraEffects,
  coverDrift,
  DEFAULT_MARK_SIZE,
  EDIT_FPS,
  endsWithBrand,
  faceInVideo,
  keptSilence,
  MUSIC_TRACK_LABELS,
  type MusicTrack,
  marksTitle,
  musicTrackSchema,
  personAt,
  phraseRange,
  placeEffectOn,
  pointInTake,
  removeBig,
  removeCameraEffect,
  removeCameraLabel,
  removeCameraMove,
  removeCompare,
  removeCovers,
  removeItem,
  removeMark,
  removeSign,
  removeStep,
  SOUND_KIT_LABELS,
  type SoundKit,
  SPELLING_MAX,
  setBeat,
  setBigText,
  setCameraEffect,
  setCameraLabel,
  setCameraMotion,
  setCameraMove,
  setCameraMovement,
  setCameraSound,
  setCameraStyle,
  setCameraText,
  setCameraTransition,
  setCameraType,
  setCardPhoto,
  setCardText,
  setCompare,
  setCover,
  setCoverSplit,
  setFace,
  setGraphic,
  setGraphicText,
  setHookBehind,
  setLogoAt,
  setMark,
  setMarkBox,
  setSignText,
  setSilence,
  setStepText,
  setVersus,
  setWordsKept,
  soundKitSchema,
  spellWord,
  tidyCameraTexts,
  toggleStrong,
  undrift,
  withCameraSound,
} from "@radev/video";
import { CameraVideo, cameraVideoFrames, cameraVideoSize } from "@radev/video/render/camera";
import type { PlayerRef } from "@remotion/player";
import { Check, Crosshair, Redo2, Save, TriangleAlert, Undo2, X } from "lucide-react";
import {
  Fragment,
  type RefObject,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  useTransition,
} from "react";
import {
  restoreCameraPlanAction,
  saveCameraPlanAction,
} from "@/app/(panel)/(studio)/edits/actions";
import { AskedOfAi } from "@/components/guides/save-as-guide";
import {
  type CameraCutSource,
  type CameraCutView,
  type CameraPhrase,
  type CameraWord,
  cameraCutView,
} from "@/lib/camera-cut";
import { CameraEffects } from "./camera-effects";
import { CameraGraphics } from "./camera-graphics";
import { CameraLabels } from "./camera-labels";
import { CameraMoves } from "./camera-moves";
import { CameraTimeline, type Picked } from "./camera-timeline";
import { type BrandColor, ColorControls } from "./color-panel";
import { AskAi, ExportButton, PanelSection, Slider, Toggle } from "./edit-panels";
import { StudioPlayer } from "./edit-player";
import type { EditorMessage } from "./editor-model";
import { useCameraSound } from "./use-camera-sound";
import { usePlayerFrame, useWide } from "./use-editor-hooks";
import { useHistory } from "./use-history";

// An on-camera cut (ADR 0037, C2 and C3): it plays with the recording's own voice, the takes over it
// and the captions word by word. On a computer it is changed from its text: take words out or bring
// them back, write one another way and mark the strong one; «Guardar» keeps a version. On a phone,
// it is watched and changed by asking the AI.

const seconds = (n: number) => n.toFixed(1).replace(".", ",");

type Selection = { anchor: number; focus: number } | null;

export function CameraCut({
  editId,
  source,
  brandColor = null,
}: {
  editId: string;
  source: CameraCutSource;
  brandColor?: BrandColor | null;
}) {
  const history = useHistory<CameraPlanDoc>(source.plan);
  const plan = history.present;
  const [saved, setSaved] = useState({ version: source.planVersion, plan: source.plan });
  const dirty = plan !== saved.plan;

  // A new version came from the server (the AI, another tab or «Volver a esta») and there is
  // nothing unsaved here: start from it. Not an older one: right after saving, the page still has
  // the version before, and going back to it lost what was done next and the undo.
  if (source.planVersion > saved.version && !dirty) {
    setSaved({ version: source.planVersion, plan: source.plan });
    history.reset(source.plan);
  }

  const bare = useMemo(() => cameraCutView(source, plan), [source, plan]);
  // The music and the effects, made in the browser from the cut (C4c).
  const sound = useCameraSound(bare?.player.sound.make ?? SILENT);
  // «Ver sin color» (K1): the footage as it was filmed, only on the player.
  const [colorOff, setColorOff] = useState(false);
  const view = useMemo(
    () =>
      bare && {
        ...bare,
        player: {
          ...withCameraSound(bare.player, sound),
          ...(colorOff ? { color: null } : {}),
        },
      },
    [bare, sound, colorOff],
  );
  const wide = useWide();
  const playerRef = useRef<PlayerRef>(null);
  const [selection, setSelection] = useState<Selection>(null);
  /** What is picked on the timeline (ADR 0053, step 4); a piece is its words, in `selection`. */
  const [picked, setPicked] = useState<Picked>(null);
  const [showTimeline, setShowTimeline] = useState(true);
  const [message, setMessage] = useState<EditorMessage>(null);
  /** Marking the face (C4a) or the circle's place (C6c) by touching the player. */
  const [marking, setMarking] = useState<"face" | "mark" | null>(null);
  const [saving, startSaving] = useTransition();

  const changeSound = (change: Partial<NonNullable<CameraPlanDoc["sound"]>>, merge?: string) =>
    history.apply((p) => setCameraSound(p, change), merge);
  const change = (next: (p: CameraPlanDoc) => CameraPlanDoc, merge?: string) => {
    setMessage(null);
    history.apply(next, merge);
  };

  /** Takes out or brings back the selected words (or a whole phrase). */
  const keep = (range: { first: number; last: number }, value: boolean) => {
    const result = setWordsKept(plan, source.transcript, range, value);
    if (!result.ok) {
      setMessage({ tone: "error", text: result.message });
      return;
    }
    history.apply(() => result.plan);
    setMessage(
      result.droppedCovers > 0
        ? {
            tone: "ok",
            text: `${result.droppedCovers === 1 ? "Salió una toma de apoyo" : `Salieron ${result.droppedCovers} tomas de apoyo`}: iba sobre palabras que sacaste.`,
          }
        : null,
    );
  };

  /** The frame of the video where a word is said, or null. */
  const frameOfWord = (id: number) =>
    bare?.phrases.flatMap((p) => p.words).find((w) => w.id === id)?.frame ?? null;

  /** A word that stays, as it is written, and its second in the video. */
  const placeOf = (id: number) => {
    const word = bare?.phrases.flatMap((p) => p.words).find((w) => w.id === id);
    return word && word.frame !== null ? { word: word.text, second: word.frame / EDIT_FPS } : null;
  };
  const goTo = (id: number) => {
    const frame = frameOfWord(id);
    if (frame !== null) playerRef.current?.seekTo(frame);
  };

  /**
   * The circle goes where the player was touched (C6c): from the frame, through how the take is
   * framed and how much it has grown, to the take.
   */
  const placeMark = (point: CameraFace) => {
    const mark = plan.mark;
    const at = mark ? frameOfWord(mark.at) : null;
    const cover = view?.player.covers.find(
      (c) => at !== null && at >= c.from && at < c.from + c.frames,
    );
    if (!mark || at === null || !cover) return;
    const now = playerRef.current?.getCurrentFrame() ?? at;
    const inside = now >= cover.from && now < cover.from + cover.frames ? now : at;
    const flat = undrift(point, coverDrift(inside - cover.from, cover.frames));
    const place = pointInTake(
      flat,
      cover.size,
      cameraVideoSize(source.edit.format),
      cover.framing,
      cover.x,
    );
    const size = mark.box ?? DEFAULT_MARK_SIZE;
    change((p) => setMarkBox(p, { ...place, w: size.w, h: size.h }), "mark");
  };

  /** Marks the circle's place: the player stops a little after its word, on its take. */
  const startMark = () => {
    if (marking === "mark") {
      setMarking(null);
      return;
    }
    const at = plan.mark ? frameOfWord(plan.mark.at) : null;
    if (at !== null) {
      playerRef.current?.pause();
      playerRef.current?.seekTo(at + 12);
    }
    setMarking("mark");
  };

  const save = () =>
    startSaving(async () => {
      const result = await saveCameraPlanAction({
        editId,
        baseVersion: saved.version,
        plan: tidyCameraTexts(plan),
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
      const result = await restoreCameraPlanAction({ editId, baseVersion: saved.version, version });
      setMessage(
        result.ok
          ? {
              tone: "ok",
              text: `Volviste a la versión ${version} (guardada como ${result.version}).`,
            }
          : { tone: "error", text: result.message },
      );
    });

  const range = selection
    ? {
        first: Math.min(selection.anchor, selection.focus),
        last: Math.max(selection.anchor, selection.focus),
      }
    : null;

  /** Takes out what is picked on the timeline or, if nothing is, the selected words. */
  const removePicked = () => {
    if (!picked) {
      if (range) keep(range, false);
      return;
    }
    setPicked(null);
    change((p) =>
      picked.kind === "cover"
        ? removeCovers(p, { first: picked.at, last: picked.at })
        : removeItem(p, picked),
    );
  };

  // Keys: Ctrl+Z / Ctrl+Shift+Z (or Ctrl+Y), Ctrl+S, Supr takes out what is selected and Escape lets
  // it go. Inside a field, the field's own keys.
  const { undo, redo } = history;
  const removable = picked !== null || range !== null;
  const keys = useRef({ dirty, saving, save, undo, redo, removable, removePicked });
  useEffect(() => {
    keys.current = { dirty, saving, save, undo, redo, removable, removePicked };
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
      } else if (!ctrl && (key === "delete" || key === "backspace") && e.removable) {
        event.preventDefault();
        e.removePicked();
      } else if (key === "escape") {
        setSelection(null);
        setPicked(null);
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

  if (!view) {
    return (
      <p className="text-sm text-tally-red">
        Falta la grabación de este corte. Volvé a subirla o pedile a la IA un corte nuevo.
      </p>
    );
  }
  if (wide === null) return <div className="h-96" aria-busy />;
  if (!wide) return <CameraPhone editId={editId} view={view} playerRef={playerRef} />;

  const captions = cameraCaptionsOf(plan, source.edit.format);
  const effectProblems = checkCameraEffects(plan, source.transcript, source.catalog.clips);
  return (
    <div className="flex flex-col gap-6">
      <div className="grid gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
        <div className="flex flex-col gap-5 lg:sticky lg:top-24 lg:self-start">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              className="studio-secondary h-8"
              onClick={history.undo}
              disabled={!history.canUndo}
              title="Deshacer (Ctrl+Z)"
            >
              <Undo2 size={15} aria-hidden />
              <span className="sr-only">Deshacer</span>
            </button>
            <button
              type="button"
              className="studio-secondary h-8"
              onClick={history.redo}
              disabled={!history.canRedo}
              title="Rehacer (Ctrl+Shift+Z)"
            >
              <Redo2 size={15} aria-hidden />
              <span className="sr-only">Rehacer</span>
            </button>
            <button
              type="button"
              className="studio-primary h-8"
              onClick={save}
              disabled={!dirty || saving}
              title="Guardar (Ctrl+S)"
            >
              <Save size={15} aria-hidden />
              {saving ? "Guardando…" : "Guardar"}
            </button>
            <span className="text-xs text-ink-dim">
              {dirty ? "Cambios sin guardar" : `Versión ${saved.version}`}
            </span>
            <div className="ml-auto">
              <ExportButton editId={editId} dirty={dirty} problems={0} />
            </div>
          </div>
          <CameraPlayer
            view={view}
            playerRef={playerRef}
            room={showTimeline ? "max(14rem, 100vh - 34rem)" : "70vh"}
            marking={
              marking === "face"
                ? {
                    kind: "face",
                    onPoint: (point) => {
                      // The recording on screen: with several, each one has its face (C10).
                      const now = playerRef.current?.getCurrentFrame() ?? 0;
                      const person = personAt(view.player, now);
                      const recording = view.recordings.find((r) => r.id === person?.asset);
                      if (!recording) return;
                      const size = cameraVideoSize(source.edit.format);
                      const face = faceInVideo(point, recording, size);
                      change((p) => setFace(p, recording.id, face), `face-${recording.id}`);
                    },
                  }
                : marking === "mark" && plan.mark
                  ? { kind: "mark", onPoint: (point) => placeMark(point) }
                  : null
            }
          />
          {message && (
            <p
              role="status"
              className={`text-sm ${message.tone === "error" ? "text-tally-red" : "text-ink-dim"}`}
            >
              {message.text}
            </p>
          )}
          {view.problems.length > 0 && (
            <ul className="flex flex-col gap-1 text-sm text-tally-amber">
              {view.problems.map((problem) => (
                <li key={problem} className="flex items-start gap-2">
                  <TriangleAlert size={15} className="mt-0.5 shrink-0" aria-hidden />
                  {problem}
                </li>
              ))}
            </ul>
          )}
          <LookReason plan={plan} />
          <PanelSection title="Estilo">
            <StyleChoice
              style={view.player.style}
              onChange={(style) => change((p) => setCameraStyle(p, style))}
            />
          </PanelSection>
          <PanelSection title="Tipografías">
            <TypeChoice
              type={view.player.type}
              onChange={(type) => change((p) => setCameraType(p, type))}
            />
          </PanelSection>
          <PanelSection title="Animación de los textos">
            <MotionChoice
              motion={view.player.motion}
              onChange={(motion) => change((p) => setCameraMotion(p, motion))}
            />
          </PanelSection>
          <PanelSection title="Movimiento de cámara">
            {plan.camera ? (
              <CameraMoves
                moves={plan.camera}
                placeOf={placeOf}
                onGo={goTo}
                onChange={(at, next) => change((p) => setCameraMove(p, at, next), `camera-${at}`)}
                onRemove={(at) => change((p) => removeCameraMove(p, at))}
              />
            ) : (
              <>
                <MovementChoice
                  movement={plan.movement ?? "none"}
                  parts={view.player.movements?.length ?? 0}
                  onChange={(movement) => change((p) => setCameraMovement(p, movement))}
                />
                <p className="text-xs text-ink-dim">
                  Este corte es de antes: la cámara la mueve una regla. Para que la decida la IA,
                  pedile «decidí vos la cámara».
                </p>
              </>
            )}
          </PanelSection>
          {plan.effects ? (
            <PanelSection title="Transiciones y efectos">
              <CameraEffects
                effects={plan.effects}
                placeOf={placeOf}
                unseen={(index) =>
                  effectProblems.find((p) => p.effect === index)?.message.replace(/^.*?\): /, "") ??
                  null
                }
                onGo={goTo}
                onChange={(at, kind) => change((p) => setCameraEffect(p, at, kind))}
                onRemove={(at) => change((p) => removeCameraEffect(p, at))}
              />
            </PanelSection>
          ) : (
            <PanelSection title="Transición">
              <TransitionChoice
                transition={plan.transition ?? "none"}
                times={view.player.transitions?.length ?? 0}
                onChange={(transition) => change((p) => setCameraTransition(p, transition))}
              />
              <p className="text-xs text-ink-dim">
                Este corte es de antes: una regla elige en qué cortes va. Para que lo decida la IA,
                pedile «decidí vos las transiciones y los efectos».
              </p>
            </PanelSection>
          )}
          <PanelSection title="Subtítulos">
            <Toggle
              checked={captions.show}
              onChange={(show) => change((p) => ({ ...p, captions: { ...captions, show } }))}
            >
              {view.player.style === "sober"
                ? "Chicos y blancos, de a pocas palabras"
                : "Palabra por palabra; la que se dice, en el color de la marca, y la fuerte en caja"}
            </Toggle>
            {captions.show && (
              <CaptionControls
                captions={captions}
                onChange={(next, merge) => change((p) => ({ ...p, captions: next }), merge)}
              />
            )}
          </PanelSection>
          <PanelSection title="Color">
            <ColorControls
              color={plan.color}
              onChange={(color, merge) => {
                setColorOff(false);
                change((p) => ({ ...p, color }), merge);
              }}
              comparing={colorOff}
              onCompare={setColorOff}
              editId={editId}
              brand={brandColor}
            />
          </PanelSection>
          <PanelSection title="Encuadre">
            {view.player.people.some((p) => p.face) ? (
              <>
                <p className="text-sm text-ink-dim">
                  {view.player.style === "sober"
                    ? "La cámara casi no se mueve: se acerca apenas en un corte sí y otro no."
                    : "La cámara se acerca o se aleja en algunos cortes, y un poco más en la palabra fuerte, apuntando a la cara."}
                  {view.recordings.length !== 1 || view.recordings[0]?.faceMarked
                    ? ""
                    : view.recordings[0]?.faceFollowed
                      ? " Sigue tu cara sola: marcala solo si querés que se quede en un punto."
                      : " Todavía no marcaste dónde está: se toma arriba y al centro."}
                </p>
                {view.recordings.length > 1 && (
                  <ul className="flex flex-col gap-1 text-xs text-ink-dim">
                    {view.recordings.map((recording, i) => (
                      <li key={recording.id}>
                        Grabación {i + 1} ({recording.ref}):{" "}
                        {recording.faceMarked
                          ? "cara marcada"
                          : recording.faceFollowed
                            ? "sigue tu cara sola"
                            : "sin marcar, se toma arriba al centro"}
                      </li>
                    ))}
                  </ul>
                )}
                <button
                  type="button"
                  className={marking === "face" ? "studio-primary h-8" : "studio-secondary h-8"}
                  aria-pressed={marking === "face"}
                  onClick={() => setMarking((m) => (m === "face" ? null : "face"))}
                >
                  <Crosshair size={15} aria-hidden />
                  {marking === "face" ? "Listo" : "Marcar dónde está la cara"}
                </button>
                {marking === "face" && (
                  <p className="text-xs text-ink-dim">
                    Tocá la cara en el video. Mientras marcás, se ve la grabación sin acercar, sin
                    tomas ni subtítulos.
                    {view.recordings.length > 1 &&
                      " Cada grabación tiene la suya: andá a una parte de cada una y marcala."}
                  </p>
                )}
              </>
            ) : (
              <p className="text-sm text-ink-dim">
                La grabación no llena el cuadro, así que la cámara no se mueve.
              </p>
            )}
          </PanelSection>
          <CameraVersions
            versions={source.versions}
            current={saved.version}
            disabled={saving || dirty}
            onRestore={restore}
          />
        </div>

        <div className="flex flex-col gap-6">
          <Doubts doubts={view.doubts} />
          <Orders orders={plan.orders ?? []} />
          <Texts
            view={view}
            plan={plan}
            hasLogo={
              source.brand.logo !== null || source.assets.some((a) => a.kind === "logo" && a.ready)
            }
            playerRef={playerRef}
            onText={(text, value) => change((p) => setCameraText(p, text, value), `text-${text}`)}
            onSign={(at, value) => change((p) => setSignText(p, at, value), `sign-${at}`)}
            onRemoveSign={(at) => change((p) => removeSign(p, at))}
            onBig={(at, value) => change((p) => setBigText(p, at, value), `big-${at}`)}
            onRemoveBig={(at) => change((p) => removeBig(p, at))}
            onHookBehind={(on) => change((p) => setHookBehind(p, on))}
            onRemoveLogo={() => change((p) => setLogoAt(p, null))}
            onStep={(at, value) => change((p) => setStepText(p, at, value), `step-${at}`)}
            onRemoveStep={(at) => change((p) => removeStep(p, at))}
            onCardText={(side, value) => change((p) => setCardText(p, side, value), `card-${side}`)}
            onCardPhoto={(side, moment) =>
              change((p) => setCardPhoto(p, source.catalog, side, moment))
            }
            onVersus={(at) => change((p) => setVersus(p, at))}
            onRemoveCompare={() => change(removeCompare)}
            markingCircle={marking === "mark"}
            onMarkPlace={startMark}
            onMarkSize={(w) =>
              change((p) => {
                const box = p.mark?.box;
                return box ? setMarkBox(p, { ...box, w, h: box.h * (w / (box.w || w)) }) : p;
              }, "mark-size")
            }
            onRemoveMark={() => {
              setMarking((m) => (m === "mark" ? null : m));
              change(removeMark);
            }}
          />
          <PanelSection title="Textos libres">
            <CameraLabels
              labels={plan.labels ?? []}
              words={view.phrases.flatMap((p) => p.words).filter((w) => w.kept)}
              onGo={goTo}
              onChange={(at, next) => change((p) => setCameraLabel(p, at, next), `label-${at}`)}
              onRemove={(at) => change((p) => removeCameraLabel(p, at))}
            />
          </PanelSection>
          <PanelSection title="Gráficos">
            <CameraGraphics
              graphics={plan.graphics ?? []}
              seen={new Set(view.player.graphics?.map((g) => g.at))}
              words={view.phrases.flatMap((p) => p.words)}
              onGo={goTo}
              onChange={(at, next) => change((p) => setGraphic(p, at, next), `graphic-${at}`)}
              onText={(at, i, text) =>
                change((p) => setGraphicText(p, at, i, text), `graphic-${at}-${i}`)
              }
              onRemove={(at) => change((p) => removeItem(p, { kind: "graphic", at }))}
            />
          </PanelSection>
          <SoundPanel
            view={view}
            plan={plan}
            playerRef={playerRef}
            onChange={(change, merge) => changeSound(change, merge)}
          />
          <TranscriptEditor
            view={view}
            plan={plan}
            range={range}
            playerRef={playerRef}
            onSelect={(next) => {
              setPicked(null);
              setSelection(next);
            }}
            onKeep={keep}
            onStrong={(id) => change((p) => toggleStrong(p, source.transcript, id))}
            onSpell={(id, text) =>
              change((p) => spellWord(p, source.transcript, id, text), `spell-${id}`)
            }
            wholePhrase={(id) => phraseRange(source.transcript, id)}
            onCover={(r, momentId) => {
              const result = setCover(plan, source.catalog, r, momentId);
              if (!result.ok) {
                setMessage({ tone: "error", text: result.message });
                return;
              }
              setMessage(null);
              history.apply(() => result.plan);
            }}
            onUncover={(r) => change((p) => removeCovers(p, r))}
            onSplit={(at, split) => change((p) => setCoverSplit(p, at, split))}
            onSign={(at, text) => change((p) => addSign(p, at, text))}
            onBig={(at, text) => change((p) => addBig(p, at, text))}
            onLogo={(at) => change((p) => setLogoAt(p, at))}
            onCamera={(at) => change((p) => setCameraMove(p, at, {}))}
            onLabel={(at, text) => change((p) => setCameraLabel(p, at, { text }))}
            onEffect={(at) =>
              change((p) => placeEffectOn(p, source.transcript, source.catalog.clips, at))
            }
            onStep={(at, text) => change((p) => addStep(p, at, text))}
            onCompare={(cards) => change((p) => setCompare(p, source.catalog, cards))}
            onMark={(at, what) => change((p) => setMark(p, at, what))}
            onVersus={(at) => change((p) => setVersus(p, at))}
            onBeat={(id) => change((p) => setBeat(p, id))}
            onSilence={(r) => change((p) => setSilence(p, r))}
          />
          <Removed removed={view.removed} />
          <AskAi
            editId={editId}
            dirty={dirty}
            placeholder="Ej.: más corto, sacá la parte del precio y dejá la segunda vez que explica el logo."
          />
        </div>
      </div>
      <div className="sticky bottom-0 z-20 bg-console pb-2">
        <button
          type="button"
          className="ml-auto block px-2 text-xs text-ink-dim hover:text-ink"
          aria-expanded={showTimeline}
          onClick={() => setShowTimeline((shown) => !shown)}
        >
          {showTimeline ? "Ocultar la línea de tiempo" : "Mostrar la línea de tiempo"}
        </button>
        {showTimeline && (
          <CameraTimeline
            view={view}
            plan={plan}
            source={source}
            playerRef={playerRef}
            range={range}
            picked={picked}
            spokenAt={(frame) => spokenWord(view.phrases, frame)}
            onPick={(next) => {
              setPicked(next);
              if (next) setSelection(null);
            }}
            onSelect={({ first, last }) => setSelection({ anchor: first, focus: last })}
            onChange={change}
            onRemove={removePicked}
            onKeep={(words, value) => {
              setSelection(null);
              keep(words, value);
            }}
          />
        )}
      </div>
    </div>
  );
}

function CameraPlayer({
  view,
  playerRef,
  marking = null,
  room,
}: {
  view: CameraCutView;
  playerRef: RefObject<PlayerRef | null>;
  /**
   * While something is marked by touching the frame: the face (the recording as it is, without
   * takes) or the circle's place (on its take); without captions.
   */
  marking?: { kind: "face" | "mark"; onPoint: (point: CameraFace) => void } | null;
  /** How tall it can be: with the timeline below, what is left of the screen. */
  room?: string;
}) {
  const { frame } = usePlayerFrame(playerRef);
  const face = personAt(view.player, frame)?.face ?? null;
  const kind = marking?.kind ?? null;
  const props = useMemo(
    () =>
      kind === "mark"
        ? {
            ...view.player,
            captions: {
              ...view.player.captions,
              settings: { ...view.player.captions.settings, show: false },
            },
          }
        : kind === "face"
          ? {
              ...view.player,
              shots: [],
              covers: [],
              captions: {
                ...view.player.captions,
                settings: { ...view.player.captions.settings, show: false },
              },
              sideLogo: null,
            }
          : view.player,
    [view.player, kind],
  );
  return (
    <div className="flex flex-col gap-2">
      <StudioPlayer
        component={CameraVideo}
        props={props}
        frames={cameraVideoFrames(view.player)}
        size={cameraVideoSize(view.player.format)}
        playerRef={playerRef}
        {...(room ? { room } : {})}
        overlay={
          marking && (marking.kind === "mark" || face) ? (
            <button
              type="button"
              aria-label={
                marking.kind === "face"
                  ? "Marcar la cara en este punto"
                  : "Marcar dónde va el círculo"
              }
              className="pointer-events-auto absolute inset-0 cursor-crosshair"
              onClick={(e) => {
                const box = e.currentTarget.getBoundingClientRect();
                marking.onPoint({
                  x: (e.clientX - box.left) / box.width,
                  y: (e.clientY - box.top) / box.height,
                });
              }}
            >
              {marking.kind === "face" && face ? (
                <span
                  className="absolute size-10 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-tally-amber shadow-[0_0_0_2px_rgba(0,0,0,0.5)]"
                  style={{ left: `${face.x * 100}%`, top: `${face.y * 100}%` }}
                />
              ) : null}
            </button>
          ) : null
        }
      />
      <p className="text-sm text-ink-dim">
        Quedan {seconds(view.seconds)} s de los {seconds(view.recordingSeconds)} que grabaste.
      </p>
    </div>
  );
}

function CaptionControls({
  captions,
  onChange,
}: {
  captions: ReturnType<typeof cameraCaptionsOf>;
  onChange: (next: ReturnType<typeof cameraCaptionsOf>, merge?: string) => void;
}) {
  const sizeId = useId();
  return (
    <>
      <Slider
        label="Altura"
        value={Math.round(captions.y * 100)}
        min={5}
        max={95}
        onChange={(v) => onChange({ ...captions, y: v / 100 }, "captions-y")}
      />
      <div className="flex flex-col gap-1.5">
        <label htmlFor={sizeId} className="studio-label">
          Tamaño
        </label>
        <select
          id={sizeId}
          value={captions.size}
          onChange={(e) =>
            onChange({ ...captions, size: e.currentTarget.value as typeof captions.size })
          }
          className="studio-field"
        >
          <option value="small">Chicos</option>
          <option value="medium">Medianos</option>
          <option value="large">Grandes</option>
        </select>
      </div>
    </>
  );
}

function CameraVersions({
  versions,
  current,
  disabled,
  onRestore,
}: {
  versions: CameraCutSource["versions"];
  current: number;
  disabled: boolean;
  onRestore: (version: number) => void;
}) {
  if (versions.length < 2) return null;
  return (
    <PanelSection
      title="Versiones"
      aside={<span className="timecode text-xs text-ink-faint">{versions.length}</span>}
    >
      <ol className="flex flex-col gap-1">
        {[...versions].reverse().map((v) => (
          <li
            key={v.version}
            className={`flex items-center justify-between gap-3 rounded-sm px-2 py-1.5 text-sm ${v.version === current ? "bg-panel-raised" : ""}`}
          >
            <span className="flex flex-col">
              <span className="text-ink">
                <span className="timecode">v{v.version}</span> · {v.byHand ? "a mano" : "de la IA"}
              </span>
              <span className="timecode text-xs text-ink-faint">{v.when}</span>
            </span>
            {v.version === current ? (
              <span className="text-xs text-ink-dim">la actual</span>
            ) : (
              <button
                type="button"
                className="studio-secondary h-7 text-xs"
                disabled={disabled}
                onClick={() => onRestore(v.version)}
              >
                Volver a esta
              </button>
            )}
          </li>
        ))}
      </ol>
    </PanelSection>
  );
}

/** The word being said: the last one that stayed and started at or before the frame. */
function spokenWord(phrases: readonly CameraPhrase[], frame: number): number | null {
  let spoken: number | null = null;
  let at = -1;
  for (const phrase of phrases) {
    for (const word of phrase.words) {
      if (word.frame !== null && word.frame <= frame && word.frame >= at) {
        spoken = word.id;
        at = word.frame;
      }
    }
  }
  return spoken;
}

const SILENT: CameraSoundMake = { seconds: 0, music: null, effects: null, kit: "classic" };

/** The music, the effects and the takes' own sound (C4c). */
function SoundPanel({
  view,
  plan,
  playerRef,
  onChange,
}: {
  view: CameraCutView;
  plan: CameraPlanDoc;
  playerRef: RefObject<PlayerRef | null>;
  onChange: (change: Partial<NonNullable<CameraPlanDoc["sound"]>>, merge?: string) => void;
}) {
  const sound = cameraSoundOf(plan);
  const uploaded = view.player.sound.music?.uploaded ?? false;
  const words = new Map(view.phrases.flatMap((p) => p.words).map((w) => [w.id, w]));
  const beat = words.get(beatWord(plan));
  const silence = keptSilence(plan, sound.silence);
  const quiet = silence
    ? view.phrases
        .flatMap((p) => p.words)
        .filter((w) => w.kept && w.id >= silence.first && w.id <= silence.last)
        .map((w) => w.text)
        .join(" ")
    : null;
  const seek = (frame: number | null | undefined) => {
    if (frame === null || frame === undefined) return;
    playerRef.current?.seekTo(Math.max(0, frame - 45));
    playerRef.current?.play();
  };
  return (
    <PanelSection title="Sonido">
      <Toggle checked={sound.music} onChange={(music) => onChange({ music })}>
        {uploaded
          ? "La música que subiste, que baja cuando se habla"
          : "Música hecha para el video, que baja cuando se habla"}
      </Toggle>
      {sound.music && (
        <>
          {!uploaded && (
            <TrackPicker
              track={sound.track ?? "groove"}
              onChange={(track) => onChange({ track })}
            />
          )}
          <Slider
            label="Volumen de la música"
            value={Math.round(sound.volume * 100)}
            onChange={(v) => onChange({ volume: v / 100 }, "sound-volume")}
          />
          {!uploaded && (
            <div className="flex flex-col gap-1 text-sm text-ink-dim">
              <p>
                El ritmo entra en{" "}
                <button
                  type="button"
                  className="text-ink underline decoration-dotted underline-offset-4"
                  onClick={() => seek(beat?.frame)}
                  title="Escuchar desde un poco antes"
                >
                  «{beat?.text ?? "?"}»
                </button>
                ; antes, solo acordes. Para cambiarlo, elegí otra palabra en el texto.
              </p>
              {quiet ? (
                <p className="flex flex-wrap items-center gap-2">
                  <span>Sin música en «{quiet}».</span>
                  <button
                    type="button"
                    className="studio-secondary h-7 text-xs"
                    onClick={() => onChange({ silence: null })}
                  >
                    Sacar el silencio
                  </button>
                </p>
              ) : (
                <p className="text-xs text-ink-faint">
                  Sin silencios. Una pregunta o un remate pega más sin música: elegilo en el texto y
                  tocá «Silencio acá».
                </p>
              )}
            </div>
          )}
        </>
      )}
      <Toggle checked={sound.effects} onChange={(effects) => onChange({ effects })}>
        Efectos: un golpe cuando entra el ritmo, un barrido en cada toma, cartel y tarjeta, un tilde
        en cada paso, el marcador del círculo, las teclas o el trazo de los textos y el cierre
      </Toggle>
      {sound.effects && (
        <SoundKitPicker kit={sound.kit ?? "classic"} onChange={(kit) => onChange({ kit })} />
      )}
      <Toggle checked={sound.takes} onChange={(takes) => onChange({ takes })}>
        El sonido de las tomas de apoyo, bajito
      </Toggle>
      <p className="text-xs text-ink-faint">
        Acá escuchás la voz como la grabaste; en el video exportado se limpia y se empareja.
      </p>
    </PanelSection>
  );
}

/** Which set of effects a video sounds with (ADR 0050). */
/** Which music of the code's (ADR 0052). */
function TrackPicker({
  track,
  onChange,
}: {
  track: MusicTrack;
  onChange: (track: MusicTrack) => void;
}) {
  const id = useId();
  return (
    <div className="flex flex-col gap-2">
      <label htmlFor={id} className="text-sm text-ink-dim">
        Tema
      </label>
      <select
        id={id}
        value={track}
        onChange={(e) => onChange(musicTrackSchema.parse(e.currentTarget.value))}
        className="studio-field h-9 text-sm"
      >
        {Object.entries(MUSIC_TRACK_LABELS).map(([value, { name }]) => (
          <option key={value} value={value}>
            {name}
          </option>
        ))}
      </select>
      <p className="text-xs text-ink-dim">{MUSIC_TRACK_LABELS[track].hint}</p>
    </div>
  );
}

function SoundKitPicker({ kit, onChange }: { kit: SoundKit; onChange: (kit: SoundKit) => void }) {
  const id = useId();
  return (
    <div className="flex flex-col gap-2">
      <label htmlFor={id} className="text-sm text-ink-dim">
        Juego de efectos
      </label>
      <select
        id={id}
        value={kit}
        onChange={(e) => onChange(soundKitSchema.parse(e.currentTarget.value))}
        className="studio-field h-9 text-sm"
      >
        {Object.entries(SOUND_KIT_LABELS).map(([value, { name }]) => (
          <option key={value} value={value}>
            {name}
          </option>
        ))}
      </select>
      <p className="text-xs text-ink-dim">{SOUND_KIT_LABELS[kit].hint}</p>
    </div>
  );
}

const signAt = (plan: CameraPlanDoc, id: number) => plan.signs?.find((s) => s.at === id);
const bigAt = (plan: CameraPlanDoc, id: number) => plan.big?.find((b) => b.at === id);
const stepAt = (plan: CameraPlanDoc, id: number) => plan.steps?.find((s) => s.at === id);

/** Why the AI chose this look (ADR 0052), and what the operator changed of it. */
function LookReason({ plan }: { plan: CameraPlanDoc }) {
  const { look } = plan;
  if (!look) return null;
  const now = cameraLookOf(plan);
  const parts = [
    { name: CAMERA_STYLE_LABELS[look.style].name, same: look.style === now.style },
    { name: CAMERA_TYPE_LABELS[look.type].name, same: look.type === now.type },
    { name: CAMERA_MOTION_LABELS[look.motion].name, same: look.motion === now.motion },
    { name: SOUND_KIT_LABELS[look.kit].name, same: look.kit === now.kit },
    {
      name: CAMERA_TRANSITION_LABELS[look.transition].name,
      same: look.transition === now.transition,
    },
    // Only in cuts from before: now the camera is decided moment by moment (ADR 0053, D3).
    ...(look.movement === "none" && now.movement === "none"
      ? []
      : [
          {
            name: CAMERA_MOVEMENT_LABELS[look.movement].name,
            same: look.movement === now.movement,
          },
        ]),
    { name: MUSIC_TRACK_LABELS[look.track].name, same: look.track === now.track },
  ];
  const changed = parts.filter((part) => !part.same).map((part) => part.name);
  return (
    <PanelSection title="Por qué este look">
      <p className="text-sm text-ink">
        {look.why ?? "Se eligió para que no se repita el de los últimos videos."}
      </p>
      <p className="text-xs text-ink-dim">
        Arrancó con: {parts.map((part) => part.name).join(" · ")}.
        {changed.length > 0 && ` Cambiaste: ${changed.join(", ")}.`}
      </p>
    </PanelSection>
  );
}

/** How the video looks (C9). */
function StyleChoice({
  style,
  onChange,
}: {
  style: CameraStyle;
  onChange: (style: CameraStyle) => void;
}) {
  const name = useId();
  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="sr-only">Estilo del video</legend>
      {cameraStyleSchema.options.map((value) => (
        <label key={value} className="flex items-start gap-2 text-sm text-ink">
          <input
            type="radio"
            name={name}
            checked={style === value}
            onChange={() => onChange(value)}
            className="mt-0.5 accent-[var(--color-ink)]"
          />
          <span>
            {CAMERA_STYLE_LABELS[value].name}
            <span className="block text-xs text-ink-dim">{CAMERA_STYLE_LABELS[value].hint}</span>
          </span>
        </label>
      ))}
    </fieldset>
  );
}

/** The types of the big texts, the signs and the end card (ADR 0047). */
function TypeChoice({
  type,
  onChange,
}: {
  type: CameraType;
  onChange: (type: CameraType) => void;
}) {
  const id = useId();
  return (
    <div className="flex flex-col gap-2">
      <label htmlFor={id} className="sr-only">
        Tipografías del video
      </label>
      <select
        id={id}
        value={type}
        onChange={(e) => onChange(cameraTypeSchema.parse(e.currentTarget.value))}
        className="studio-field h-9 text-sm"
      >
        {Object.entries(CAMERA_TYPE_LABELS).map(([value, { name }]) => (
          <option key={value} value={value}>
            {name}
          </option>
        ))}
      </select>
      <p className="text-xs text-ink-dim">
        {CAMERA_TYPE_LABELS[type].hint} En el texto del comienzo, las palabras gigantes, los
        carteles y la placa final.
      </p>
    </div>
  );
}

/** How the camera keeps moving (ADR 0052). `parts`: on how many stretches of the talk. */
function MovementChoice({
  movement,
  parts,
  onChange,
}: {
  movement: CameraMovementChoice;
  parts: number;
  onChange: (movement: CameraMovementChoice) => void;
}) {
  const id = useId();
  return (
    <div className="flex flex-col gap-2">
      <label htmlFor={id} className="sr-only">
        Movimiento de cámara del video
      </label>
      <select
        id={id}
        value={movement}
        onChange={(e) => onChange(cameraMovementChoiceSchema.parse(e.currentTarget.value))}
        className="studio-field h-9 text-sm"
      >
        {Object.entries(CAMERA_MOVEMENT_LABELS).map(([value, { name }]) => (
          <option key={value} value={value}>
            {name}
          </option>
        ))}
      </select>
      <p className="text-xs text-ink-dim">
        {CAMERA_MOVEMENT_LABELS[movement].hint}
        {movement !== "none" &&
          (parts === 0
            ? " En este corte no hay un lugar donde entre bien."
            : " Se queda quieta mientras hay un cartel o un texto junto a la persona.")}
      </p>
    </div>
  );
}

/** What happens on some of the cuts (ADR 0052). `times`: on how many. */
function TransitionChoice({
  transition,
  times,
  onChange,
}: {
  transition: CameraTransitionChoice;
  times: number;
  onChange: (transition: CameraTransitionChoice) => void;
}) {
  const id = useId();
  return (
    <div className="flex flex-col gap-2">
      <label htmlFor={id} className="sr-only">
        Transición del video
      </label>
      <select
        id={id}
        value={transition}
        onChange={(e) => onChange(cameraTransitionChoiceSchema.parse(e.currentTarget.value))}
        className="studio-field h-9 text-sm"
      >
        {Object.entries(CAMERA_TRANSITION_LABELS).map(([value, { name }]) => (
          <option key={value} value={value}>
            {name}
          </option>
        ))}
      </select>
      <p className="text-xs text-ink-dim">
        {CAMERA_TRANSITION_LABELS[transition].hint}
        {transition !== "none" &&
          (times === 0
            ? " En este corte no hay un lugar donde entre bien."
            : ` Va en ${times === 1 ? "un corte" : `${times} cortes`}, con aire entre uno y otro.`)}
      </p>
    </div>
  );
}

/** How the texts come in (ADR 0048). */
function MotionChoice({
  motion,
  onChange,
}: {
  motion: CameraMotion;
  onChange: (motion: CameraMotion) => void;
}) {
  const id = useId();
  return (
    <div className="flex flex-col gap-2">
      <label htmlFor={id} className="sr-only">
        Cómo entran los textos
      </label>
      <select
        id={id}
        value={motion}
        onChange={(e) => onChange(cameraMotionSchema.parse(e.currentTarget.value))}
        className="studio-field h-9 text-sm"
      >
        {Object.entries(CAMERA_MOTION_LABELS).map(([value, { name }]) => (
          <option key={value} value={value}>
            {name}
          </option>
        ))}
      </select>
      <p className="text-xs text-ink-dim">
        {CAMERA_MOTION_LABELS[motion].hint}
        {marksTitle(motion) &&
          " En el texto del comienzo, si va adelante de la persona, y en la placa final."}
      </p>
    </div>
  );
}

/** The logo beside the face (C9): from which word, or how to put it. */
function SideLogoRow({
  word,
  shown,
  hasLogo,
  onSeek,
  onRemove,
}: {
  word: { text: string; kept: boolean; frame: number | null } | null | undefined;
  shown: boolean;
  hasLogo: boolean;
  onSeek: (frame: number | null | undefined) => void;
  onRemove: () => void;
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-sm text-ink">Logo al lado de la cara</span>
      {word ? (
        <div className="flex items-center gap-2">
          <button
            type="button"
            className="min-w-0 flex-1 truncate text-left text-xs text-ink-dim hover:text-ink"
            onClick={() => onSeek(word.frame === null ? null : word.frame + 15)}
            title="Ver dónde aparece"
          >
            desde «{word.text}»
          </button>
          <button
            type="button"
            className="studio-secondary h-8"
            onClick={onRemove}
            title="Sacar el logo de al lado de la cara"
          >
            <X size={14} aria-hidden />
            <span className="sr-only">Sacar el logo de al lado de la cara</span>
          </button>
        </div>
      ) : (
        <p className="text-xs text-ink-faint">
          No aparece. Elegí en el texto la palabra donde hablás de la marca y tocá «Logo acá».
        </p>
      )}
      {word && !shown && (
        <p className="text-xs text-tally-amber">
          {hasLogo
            ? "No se ve: esa palabra no quedó, o ahí hay una toma u otro texto."
            : "No se ve: la marca no tiene un logo cargado."}
        </p>
      )}
    </div>
  );
}

/**
 * The texts over the video: the big one at the start, the signs and the end card (C4b), and the
 * list of steps (C6a).
 */
function Texts({
  view,
  plan,
  hasLogo,
  playerRef,
  onText,
  onSign,
  onRemoveSign,
  onBig,
  onRemoveBig,
  onHookBehind,
  onRemoveLogo,
  onStep,
  onRemoveStep,
  onCardText,
  onCardPhoto,
  onVersus,
  onRemoveCompare,
  markingCircle,
  onMarkPlace,
  onMarkSize,
  onRemoveMark,
}: {
  view: CameraCutView;
  plan: CameraPlanDoc;
  hasLogo: boolean;
  playerRef: RefObject<PlayerRef | null>;
  onText: (text: "hook" | "closing", value: string) => void;
  onSign: (at: number, value: string) => void;
  onRemoveSign: (at: number) => void;
  onBig: (at: number, value: string) => void;
  onRemoveBig: (at: number) => void;
  onHookBehind: (on: boolean) => void;
  onRemoveLogo: () => void;
  onStep: (at: number, value: string) => void;
  onRemoveStep: (at: number) => void;
  onCardText: (side: "a" | "b", value: string) => void;
  onCardPhoto: (side: "a" | "b", moment: string | null) => void;
  onVersus: (at: number | null) => void;
  onRemoveCompare: () => void;
  markingCircle: boolean;
  onMarkPlace: () => void;
  onMarkSize: (w: number) => void;
  onRemoveMark: () => void;
}) {
  const hookId = useId();
  const closingId = useId();
  const words = useMemo(
    () => new Map(view.phrases.flatMap((p) => p.words).map((w) => [w.id, w])),
    [view.phrases],
  );
  const seek = (frame: number | null | undefined) => {
    if (frame === null || frame === undefined) return;
    playerRef.current?.pause();
    playerRef.current?.seekTo(frame);
  };
  const end = view.player.closing?.from ?? null;
  return (
    <PanelSection title="Textos sobre el video">
      <div className="flex flex-col gap-1.5">
        <label htmlFor={hookId} className="text-sm text-ink">
          Texto del comienzo
        </label>
        <input
          id={hookId}
          value={plan.hook ?? ""}
          maxLength={CAMERA_TEXT_MAX}
          placeholder="Sin texto del comienzo"
          lang="es"
          onChange={(e) => onText("hook", e.currentTarget.value)}
          onFocus={() => seek(10)}
          className="studio-field h-9 text-sm"
        />
        <p className="text-xs text-ink-faint">
          Grande, arriba, los primeros segundos. Hasta 6 palabras se lee bien.
        </p>
        <Toggle checked={plan.hookBehind ?? false} onChange={onHookBehind}>
          Detrás de la persona, como las palabras gigantes
        </Toggle>
      </div>

      {view.player.style === "sober" && (
        <SideLogoRow
          word={plan.logoAt === null || plan.logoAt === undefined ? null : words.get(plan.logoAt)}
          shown={view.player.sideLogo !== null}
          hasLogo={hasLogo}
          onSeek={seek}
          onRemove={onRemoveLogo}
        />
      )}

      <div className="flex flex-col gap-1.5">
        <span className="text-sm text-ink">Palabras gigantes</span>
        {(plan.big ?? []).length === 0 ? (
          <p className="text-xs text-ink-faint">
            Ninguna. Elegí en el texto de una a {CAMERA_BIG_WORDS} palabras seguidas y tocá «Palabra
            gigante».
          </p>
        ) : (
          <ul className="flex flex-col gap-1.5">
            {(plan.big ?? []).map((big) => {
              const word = words.get(big.at);
              const shown = view.player.behind.some((b) => b.at === big.at);
              return (
                <li key={big.at} className="flex flex-col gap-1">
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      className="w-28 shrink-0 truncate text-left text-xs text-ink-dim hover:text-ink"
                      onClick={() => seek(word?.frame)}
                      title="Ver dónde aparece"
                    >
                      en «{word?.text ?? "?"}»
                    </button>
                    <label className="sr-only" htmlFor={`big-${big.at}`}>
                      Qué dice la palabra gigante en «{word?.text}»
                    </label>
                    <input
                      id={`big-${big.at}`}
                      value={big.text}
                      maxLength={CAMERA_BIG_MAX}
                      lang="es"
                      onChange={(e) => onBig(big.at, e.currentTarget.value)}
                      onFocus={() => seek(word?.frame === null ? null : (word?.frame ?? 0) + 8)}
                      className="studio-field h-8 min-w-0 flex-1 text-sm"
                    />
                    <button
                      type="button"
                      className="studio-secondary h-8"
                      onClick={() => onRemoveBig(big.at)}
                      title="Sacar la palabra gigante"
                    >
                      <X size={14} aria-hidden />
                      <span className="sr-only">Sacar la palabra gigante</span>
                    </button>
                  </div>
                  {!shown && (
                    <p className="text-xs text-tally-amber">
                      No se ve: ahí hay una toma u otro texto (el del comienzo, un cartel, los pasos
                      o la comparación).
                    </p>
                  )}
                </li>
              );
            })}
          </ul>
        )}
        <p className="text-xs text-ink-faint">
          Acá se ven por delante: en el video final quedan detrás de la persona, arriba de la
          cabeza. Hasta {CAMERA_BIGS_MAX}; cada una suma cerca de un minuto al exportar.
        </p>
      </div>

      <div className="flex flex-col gap-1.5">
        <span className="text-sm text-ink">Carteles</span>
        {(plan.signs ?? []).length === 0 ? (
          <p className="text-xs text-ink-faint">
            Ninguno. Si el video enumera cosas, elegí en el texto la palabra donde empieza cada una
            y tocá «Poner un cartel».
          </p>
        ) : (
          <ul className="flex flex-col gap-1.5">
            {(plan.signs ?? []).map((sign) => {
              const word = words.get(sign.at);
              return (
                <li key={sign.at} className="flex items-center gap-2">
                  <button
                    type="button"
                    className="w-28 shrink-0 truncate text-left text-xs text-ink-dim hover:text-ink"
                    onClick={() => seek(word?.frame)}
                    title="Ver dónde aparece"
                  >
                    en «{word?.text ?? "?"}»
                  </button>
                  <label className="sr-only" htmlFor={`sign-${sign.at}`}>
                    Qué dice el cartel en «{word?.text}»
                  </label>
                  <input
                    id={`sign-${sign.at}`}
                    value={sign.text}
                    maxLength={CAMERA_SIGN_MAX}
                    lang="es"
                    onChange={(e) => onSign(sign.at, e.currentTarget.value)}
                    onFocus={() => seek(word?.frame)}
                    className="studio-field h-8 min-w-0 flex-1 text-sm"
                  />
                  <button
                    type="button"
                    className="studio-secondary h-8"
                    onClick={() => onRemoveSign(sign.at)}
                    title="Sacar el cartel"
                  >
                    <X size={14} aria-hidden />
                    <span className="sr-only">Sacar el cartel</span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
        <p className="text-xs text-ink-faint">
          «2. Las costuras»: el número va en el color de la marca.
        </p>
      </div>

      <div className="flex flex-col gap-1.5">
        <span className="text-sm text-ink">Pasos</span>
        {(plan.steps ?? []).length === 0 ? (
          <p className="text-xs text-ink-faint">
            Ninguno. Si nombra partes o acciones una atrás de la otra sin contarlas, elegí en el
            texto la palabra de cada una y tocá «Poner un paso».
          </p>
        ) : (
          <ul className="flex flex-col gap-1.5">
            {(plan.steps ?? []).map((step) => {
              const word = words.get(step.at);
              return (
                <li key={step.at} className="flex items-center gap-2">
                  <button
                    type="button"
                    className="w-28 shrink-0 truncate text-left text-xs text-ink-dim hover:text-ink"
                    onClick={() => seek(word?.frame)}
                    title="Ver dónde aparece"
                  >
                    en «{word?.text ?? "?"}»
                  </button>
                  <label className="sr-only" htmlFor={`step-${step.at}`}>
                    Qué dice el paso en «{word?.text}»
                  </label>
                  <input
                    id={`step-${step.at}`}
                    value={step.text}
                    maxLength={CAMERA_STEP_MAX}
                    lang="es"
                    onChange={(e) => onStep(step.at, e.currentTarget.value)}
                    onFocus={() => seek(word?.frame === null ? null : (word?.frame ?? 0) + 15)}
                    className="studio-field h-8 min-w-0 flex-1 text-sm"
                  />
                  <button
                    type="button"
                    className="studio-secondary h-8"
                    onClick={() => onRemoveStep(step.at)}
                    title="Sacar el paso"
                  >
                    <X size={14} aria-hidden />
                    <span className="sr-only">Sacar el paso</span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
        <p className="text-xs text-ink-faint">
          Una lista arriba a la izquierda que se tilda a medida que los nombra: de 3 a{" "}
          {CAMERA_STEPS_MAX}, una o dos palabras cada uno. Mientras está, no se ven los carteles.
        </p>
      </div>

      <Circle
        plan={plan}
        words={words}
        marking={markingCircle}
        onPlace={onMarkPlace}
        onSize={onMarkSize}
        onRemove={onRemoveMark}
      />

      <Comparison
        plan={plan}
        view={view}
        words={words}
        seek={seek}
        onCardText={onCardText}
        onCardPhoto={onCardPhoto}
        onVersus={onVersus}
        onRemove={onRemoveCompare}
      />

      <div className="flex flex-col gap-1.5">
        <label htmlFor={closingId} className="text-sm text-ink">
          Placa final
        </label>
        <input
          id={closingId}
          value={plan.closing ?? ""}
          maxLength={CAMERA_TEXT_MAX}
          placeholder="Sin placa final"
          lang="es"
          onChange={(e) => onText("closing", e.currentTarget.value)}
          onFocus={() => seek(end === null ? null : end + 40)}
          className="studio-field h-9 text-sm"
        />
        {plan.brandClosing && (
          <div className="flex flex-wrap items-center gap-2">
            {endsWithBrand(plan) ? (
              <>
                <span className="text-xs text-ink-dim">Es la frase fija de la marca.</span>
                {plan.aiClosing && (
                  <button
                    type="button"
                    className="console-button"
                    onClick={() => onText("closing", plan.aiClosing ?? "")}
                  >
                    Usar la de la IA: «{plan.aiClosing}»
                  </button>
                )}
              </>
            ) : (
              <button
                type="button"
                className="console-button"
                onClick={() => onText("closing", plan.brandClosing ?? "")}
              >
                Usar la de la marca: «{plan.brandClosing}»
              </button>
            )}
          </div>
        )}
        <p className="text-xs text-ink-faint">
          Después de que termina de hablar,{" "}
          {hasLogo ? "con el logo de la marca" : "sin logo (la marca no tiene uno cargado)"}. Suma
          unos 3 segundos al video.
        </p>
      </div>
    </PanelSection>
  );
}

/** The circle by hand (C6c): where it goes and how big, or taking it out. */
function Circle({
  plan,
  words,
  marking,
  onPlace,
  onSize,
  onRemove,
}: {
  plan: CameraPlanDoc;
  words: Map<number, CameraWord>;
  marking: boolean;
  onPlace: () => void;
  onSize: (w: number) => void;
  onRemove: () => void;
}) {
  const { mark } = plan;
  if (!mark) {
    return (
      <div className="flex flex-col gap-1.5">
        <span className="text-sm text-ink">Círculo</span>
        <p className="text-xs text-ink-faint">
          Ninguno. Para señalar algo que se ve en una toma (un logo, una terminación), elegí en el
          texto la palabra que tiene esa toma encima y tocá «Círculo acá».
        </p>
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-sm text-ink">Círculo</span>
        <span className="text-xs text-ink-dim">
          sobre {mark.what}, en «{words.get(mark.at)?.text ?? "?"}»
        </span>
        <button type="button" className="studio-secondary ml-auto h-7 text-xs" onClick={onRemove}>
          Sacar el círculo
        </button>
      </div>
      {!mark.box && (
        <p className="flex items-start gap-2 text-xs text-tally-amber">
          <TriangleAlert size={14} className="mt-0.5 shrink-0" aria-hidden />
          Todavía no tiene lugar, así que no se dibuja: marcá dónde va.
        </p>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          className={marking ? "studio-primary h-8" : "studio-secondary h-8"}
          aria-pressed={marking}
          onClick={onPlace}
        >
          <Crosshair size={15} aria-hidden />
          {marking ? "Listo" : "Marcar dónde va"}
        </button>
        {marking && (
          <span className="text-xs text-ink-dim">
            Tocá en el video, sobre la toma, el centro de lo que querés señalar.
          </span>
        )}
      </div>
      {mark.box && (
        <Slider
          label="Tamaño"
          value={Math.round(mark.box.w * 100)}
          min={4}
          max={60}
          onChange={(v) => onSize(v / 100)}
        />
      )}
      <p className="text-xs text-ink-faint">
        Queda quieto sobre la toma: va bien en fotos y tomas quietas.
      </p>
    </div>
  );
}

/** The comparison (C6b): what each card says and shows, the «≠» and taking it out. */
function Comparison({
  plan,
  view,
  words,
  seek,
  onCardText,
  onCardPhoto,
  onVersus,
  onRemove,
}: {
  plan: CameraPlanDoc;
  view: CameraCutView;
  words: Map<number, CameraWord>;
  seek: (frame: number | null | undefined) => void;
  onCardText: (side: "a" | "b", value: string) => void;
  onCardPhoto: (side: "a" | "b", moment: string | null) => void;
  onVersus: (at: number | null) => void;
  onRemove: () => void;
}) {
  const [picking, setPicking] = useState<"a" | "b" | null>(null);
  const { compare } = plan;
  if (!compare) {
    return (
      <div className="flex flex-col gap-1.5">
        <span className="text-sm text-ink">Comparación</span>
        <p className="text-xs text-ink-faint">
          Ninguna. Si pone dos cosas frente a frente («esta y esta otra»), elegí en el texto desde
          la palabra de la primera hasta la de la segunda (con Shift) y tocá «Comparar».
        </p>
      </div>
    );
  }
  const versus = compare.versus === null ? null : words.get(compare.versus);
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center gap-2">
        <span className="text-sm text-ink">Comparación</span>
        <button
          type="button"
          className="studio-secondary ml-auto h-7 text-xs"
          onClick={() => {
            setPicking(null);
            onRemove();
          }}
        >
          Sacar la comparación
        </button>
      </div>
      {(["a", "b"] as const).map((side) => {
        const card = compare[side];
        const word = words.get(card.at);
        const thumb = view.moments.find((m) => m.id === card.photo?.moment)?.thumb ?? null;
        return (
          <div key={side} className="flex items-center gap-2">
            <button
              type="button"
              aria-expanded={picking === side}
              onClick={() => setPicking((p) => (p === side ? null : side))}
              title={card.photo ? `Foto: ${card.photo.shows}. Cambiarla` : "Ponerle una foto"}
              className="h-12 w-16 shrink-0 overflow-hidden rounded-sm border border-bezel bg-panel text-[10px] text-ink-faint hover:border-ink-dim"
            >
              {thumb ? (
                // biome-ignore lint/performance/noImgElement: a kept frame of the edit, served by the panel
                <img src={thumb} alt="" className="h-full w-full object-cover" />
              ) : card.photo ? (
                card.photo.asset
              ) : (
                "Sin foto"
              )}
            </button>
            <button
              type="button"
              className="w-24 shrink-0 truncate text-left text-xs text-ink-dim hover:text-ink"
              onClick={() => seek(word?.frame === null ? null : (word?.frame ?? 0) + 15)}
              title="Ver dónde aparece"
            >
              en «{word?.text ?? "?"}»
            </button>
            <label className="sr-only" htmlFor={`card-${side}`}>
              Qué dice la tarjeta en «{word?.text}»
            </label>
            <input
              id={`card-${side}`}
              value={card.text}
              maxLength={CAMERA_CARD_MAX}
              placeholder="Solo la foto"
              lang="es"
              onChange={(e) => onCardText(side, e.currentTarget.value)}
              onFocus={() => seek(word?.frame === null ? null : (word?.frame ?? 0) + 15)}
              className="studio-field h-8 min-w-0 flex-1 text-sm"
            />
          </div>
        );
      })}
      {picking && (
        <section aria-label="Foto de la tarjeta" className="flex flex-col gap-2">
          <p className="text-xs text-ink-dim">
            Qué se ve en la tarjeta de «{words.get(compare[picking].at)?.text}»: un cuadro quieto
            del medio de ese momento.
          </p>
          <ul className="grid grid-cols-[repeat(auto-fill,minmax(7rem,1fr))] gap-2">
            <li>
              <button
                type="button"
                onClick={() => {
                  onCardPhoto(picking, null);
                  setPicking(null);
                }}
                className="flex aspect-video w-full items-center justify-center rounded-sm border border-bezel text-xs text-ink-dim hover:bg-panel-raised"
              >
                Sin foto
              </button>
            </li>
            {view.moments.map((moment) => (
              <li key={moment.id}>
                <button
                  type="button"
                  onClick={() => {
                    onCardPhoto(picking, moment.id);
                    setPicking(null);
                  }}
                  title={moment.shows}
                  className="flex w-full flex-col gap-1 rounded-sm border border-bezel p-1 text-left text-xs hover:bg-panel-raised"
                >
                  {moment.thumb ? (
                    // biome-ignore lint/performance/noImgElement: a kept frame of the edit, served by the panel
                    <img
                      src={moment.thumb}
                      alt=""
                      loading="lazy"
                      className="aspect-video w-full rounded-sm bg-panel object-cover"
                    />
                  ) : null}
                  <span className="line-clamp-2 text-ink">{moment.shows}</span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
      <p className="flex flex-wrap items-center gap-2 text-xs text-ink-faint">
        {versus ? (
          <>
            <span>El «≠» cae en «{versus.text}».</span>
            <button
              type="button"
              className="studio-secondary h-7 text-xs"
              onClick={() => onVersus(null)}
            >
              Sacar el «≠»
            </button>
          </>
        ) : (
          <span>
            Sin «≠». Si dice que son distintas, elegí esa palabra en el texto y tocá «El ≠ acá».
          </span>
        )}
      </p>
    </div>
  );
}

function TranscriptEditor({
  view,
  plan,
  range,
  playerRef,
  onSelect,
  onKeep,
  onStrong,
  onSpell,
  wholePhrase,
  onCover,
  onUncover,
  onSplit,
  onSign,
  onBig,
  onLogo,
  onCamera,
  onEffect,
  onLabel,
  onStep,
  onCompare,
  onVersus,
  onMark,
  onBeat,
  onSilence,
}: {
  view: CameraCutView;
  plan: CameraPlanDoc;
  range: { first: number; last: number } | null;
  playerRef: RefObject<PlayerRef | null>;
  onSelect: (selection: Selection) => void;
  onKeep: (range: { first: number; last: number }, keep: boolean) => void;
  onStrong: (id: number) => void;
  onSpell: (id: number, text: string) => void;
  wholePhrase: (id: number) => { first: number; last: number } | null;
  onCover: (range: { first: number; last: number }, momentId: string) => void;
  onUncover: (range: { first: number; last: number }) => void;
  onSplit: (at: number, split: boolean) => void;
  onSign: (at: number, text: string) => void;
  onBig: (at: number, text: string) => void;
  onLogo: (at: number) => void;
  onCamera: (at: number) => void;
  onEffect: (at: number) => void;
  onLabel: (at: number, text: string) => void;
  onStep: (at: number, text: string) => void;
  onCompare: (cards: { a: { at: number; text: string }; b: { at: number; text: string } }) => void;
  onVersus: (at: number) => void;
  onMark: (at: number, what: string) => void;
  onBeat: (id: number) => void;
  onSilence: (range: { first: number; last: number }) => void;
}) {
  const { frame, playing } = usePlayerFrame(playerRef);
  const [picking, setPicking] = useState(false);
  const spoken = playing ? spokenWord(view.phrases, frame) : null;
  const words = useMemo(() => view.phrases.flatMap((p) => p.words), [view.phrases]);
  const selected = range ? words.filter((w) => w.id >= range.first && w.id <= range.last) : [];
  const single = selected.length === 1 ? selected[0] : undefined;
  const spellId = useId();
  const anchor = useRef<number | null>(null);
  const coverOf = (id: number) => view.covers.find((c) => id >= c.first && id <= c.last);
  const music = cameraSoundOf(plan).music;
  const beat = music ? beatWord(plan) : null;
  const silence = music ? keptSilence(plan, cameraSoundOf(plan).silence) : null;
  const touched = range
    ? view.covers.filter((c) => c.first <= range.last && c.last >= range.first)
    : [];
  const allKept = selected.length > 0 && selected.every((w) => w.kept);

  const pick = (word: CameraWord, extend: boolean) => {
    if (extend && anchor.current !== null) {
      onSelect({ anchor: anchor.current, focus: word.id });
      return;
    }
    anchor.current = word.id;
    setPicking(false);
    onSelect({ anchor: word.id, focus: word.id });
    if (word.frame !== null) {
      playerRef.current?.pause();
      playerRef.current?.seekTo(word.frame);
    }
  };

  const play = (from: number | null) => {
    if (from === null) return;
    playerRef.current?.seekTo(from);
    playerRef.current?.play();
  };

  return (
    <PanelSection
      title="Lo que se dice"
      aside={<span className="text-xs text-ink-faint">{plan.pieces.length} pedazos</span>}
    >
      <p className="text-sm text-ink-dim">
        {view.idea} Tocá una palabra para elegirla, con Shift un tramo; Supr lo saca. Lo tachado no
        está en el video.
      </p>
      {view.request && <AskedOfAi work="camera" text={view.request} />}

      <div
        className="sticky top-16 z-10 flex min-h-11 flex-wrap items-center gap-2 rounded-md border border-bezel bg-panel-raised px-3 py-2 text-sm"
        aria-live="polite"
      >
        {range && selected.length > 0 ? (
          <>
            <span className="max-w-full truncate text-ink">
              «{selected.map((w) => w.text).join(" ")}»
            </span>
            {selected.some((w) => w.kept) && (
              <button
                type="button"
                className="studio-secondary h-7 text-xs"
                onClick={() => onKeep(range, false)}
              >
                Sacar
              </button>
            )}
            {selected.some((w) => !w.kept) && (
              <button
                type="button"
                className="studio-secondary h-7 text-xs"
                onClick={() => onKeep(range, true)}
              >
                Recuperar
              </button>
            )}
            {single?.kept && (
              <>
                <button
                  type="button"
                  className="studio-secondary h-7 text-xs"
                  aria-pressed={single.strong}
                  onClick={() => onStrong(single.id)}
                >
                  {single.strong ? "Ya no es la fuerte" : "Palabra fuerte"}
                </button>
                <label htmlFor={spellId} className="sr-only">
                  Cómo se escribe en los subtítulos
                </label>
                <input
                  id={spellId}
                  key={single.id}
                  defaultValue={single.text}
                  maxLength={SPELLING_MAX}
                  lang="es"
                  onChange={(e) => onSpell(single.id, e.currentTarget.value)}
                  className="studio-field h-7 w-36 text-xs"
                />
                {single.text !== single.heard && (
                  <span className="text-xs text-ink-faint">Se oyó «{single.heard}»</span>
                )}
              </>
            )}
            {allKept && view.moments.length > 0 && (
              <button
                type="button"
                className="studio-secondary h-7 text-xs"
                aria-expanded={picking}
                onClick={() => setPicking((p) => !p)}
              >
                {touched.length > 0 ? "Cambiar la toma" : "Poner una toma"}
              </button>
            )}
            {touched.length === 1 &&
              touched[0] &&
              !touched[0].marked &&
              view.player.people.some((p) => p.face) && (
                <button
                  type="button"
                  className="studio-secondary h-7 text-xs"
                  title="La toma en una parte y vos en la otra, los dos a la vista"
                  aria-pressed={touched[0].split}
                  onClick={() => touched[0] && onSplit(touched[0].first, !touched[0].split)}
                >
                  Pantalla partida
                </button>
              )}
            {touched.length > 0 && (
              <button
                type="button"
                className="studio-secondary h-7 text-xs"
                onClick={() => onUncover(range)}
              >
                {touched.length === 1 ? "Sacar la toma" : `Sacar las ${touched.length} tomas`}
              </button>
            )}
            {selected[0]?.kept && selected[0].id !== beat && (
              <button
                type="button"
                className="studio-secondary h-7 text-xs"
                title="El ritmo de la música entra en esta palabra"
                onClick={() => onBeat(range.first)}
              >
                Que entre el ritmo acá
              </button>
            )}
            {allKept && (
              <button
                type="button"
                className="studio-secondary h-7 text-xs"
                title="Sin música mientras dice esto: pega más. El ritmo vuelve con el pedazo siguiente"
                onClick={() => onSilence(range)}
              >
                Silencio acá
              </button>
            )}
            {selected[0]?.kept && (
              <button
                type="button"
                className="studio-secondary h-7 text-xs"
                title="Un cartel desde esta palabra, cuando el video enumera cosas"
                onClick={() => {
                  const count = (plan.signs ?? []).filter((x) => x.at < range.first).length;
                  const said = selected
                    .filter((w) => w.kept)
                    .map((w) => w.text.replace(/[.,;:!?¿¡]+/g, ""))
                    .join(" ");
                  const label = said.charAt(0).toUpperCase() + said.slice(1);
                  onSign(range.first, `${count + 1}. ${label}`);
                }}
              >
                {signAt(plan, range.first) ? "Rehacer el cartel" : "Poner un cartel"}
              </button>
            )}
            {allKept &&
              selected.length <= CAMERA_BIG_WORDS &&
              (bigAt(plan, range.first) || (plan.big ?? []).length < CAMERA_BIGS_MAX) && (
                <button
                  type="button"
                  className="studio-secondary h-7 text-xs"
                  title="Enorme, detrás de la persona, mientras lo dice"
                  onClick={() =>
                    onBig(
                      range.first,
                      selected.map((w) => w.text.replace(/[.,;:]+/g, "")).join(" "),
                    )
                  }
                >
                  {bigAt(plan, range.first) ? "Rehacer la palabra gigante" : "Palabra gigante"}
                </button>
              )}
            {plan.camera &&
              selected[0]?.kept &&
              plan.camera.length < CAMERA_MOVES_MAX &&
              !plan.camera.some((m) => m.at === range.first) && (
                <button
                  type="button"
                  className="studio-secondary h-7 text-xs"
                  title="La cámara se acerca desde esta palabra; se ajusta en «Movimiento de cámara»"
                  onClick={() => onCamera(range.first)}
                >
                  Mover la cámara acá
                </button>
              )}
            {selected[0]?.kept &&
              (plan.labels ?? []).length < CAMERA_LABELS_MAX &&
              !plan.labels?.some((l) => l.at === range.first) && (
                <button
                  type="button"
                  className="studio-secondary h-7 text-xs"
                  title="Un texto donde quieras; qué dice, dónde y hasta cuándo se cambia en «Textos libres»"
                  onClick={() =>
                    onLabel(
                      range.first,
                      selected
                        .filter((w) => w.kept)
                        .map((w) => w.text.replace(/[.,;:]+/g, ""))
                        .join(" "),
                    )
                  }
                >
                  Texto acá
                </button>
              )}
            {plan.effects &&
              selected[0]?.kept &&
              !plan.effects.some((e) => e.at === range.first) && (
                <button
                  type="button"
                  className="studio-secondary h-7 text-xs"
                  title="Una transición si hay un corte en esta palabra; si no, un golpe de zoom. Se cambia en «Transiciones y efectos»"
                  onClick={() => onEffect(range.first)}
                >
                  Efecto acá
                </button>
              )}
            {view.player.style === "sober" && selected[0]?.kept && plan.logoAt !== range.first && (
              <button
                type="button"
                className="studio-secondary h-7 text-xs"
                title="El logo, un par de segundos al lado de la cara, desde esta palabra"
                onClick={() => onLogo(range.first)}
              >
                Logo acá
              </button>
            )}
            {selected[0]?.kept &&
              (stepAt(plan, range.first) || (plan.steps ?? []).length < CAMERA_STEPS_MAX) && (
                <button
                  type="button"
                  className="studio-secondary h-7 text-xs"
                  title="Un paso de la lista que se tilda, cuando nombra partes o acciones seguidas"
                  onClick={() => {
                    const said = selected
                      .filter((w) => w.kept)
                      .slice(0, 2)
                      .map((w) => w.text.replace(/[.,;:!?¿¡]+/g, ""))
                      .join(" ");
                    onStep(range.first, said.charAt(0).toUpperCase() + said.slice(1));
                  }}
                >
                  {stepAt(plan, range.first) ? "Rehacer el paso" : "Poner un paso"}
                </button>
              )}
            {range.last > range.first && selected[0]?.kept && selected.at(-1)?.kept && (
              <button
                type="button"
                className="studio-secondary h-7 text-xs"
                title="Dos tarjetas con foto: la primera palabra elegida y la última"
                onClick={() => {
                  const label = (w: CameraWord | undefined) => {
                    const t = (w?.text ?? "").replace(/[.,;:!?¿¡]+/g, "");
                    return t.charAt(0).toUpperCase() + t.slice(1);
                  };
                  onCompare({
                    a: { at: range.first, text: label(selected[0]) },
                    b: { at: range.last, text: label(selected.at(-1)) },
                  });
                }}
              >
                {plan.compare ? "Rehacer la comparación" : "Comparar"}
              </button>
            )}
            {single?.kept &&
              plan.compare &&
              single.id > plan.compare.b.at &&
              single.id !== plan.compare.versus && (
                <button
                  type="button"
                  className="studio-secondary h-7 text-xs"
                  title="El signo de distinto entre las dos tarjetas, en esta palabra"
                  onClick={() => onVersus(single.id)}
                >
                  El ≠ acá
                </button>
              )}
            {single?.kept && coverOf(single.id) && plan.mark?.at !== single.id && (
              <button
                type="button"
                className="studio-secondary h-7 text-xs"
                title="Un círculo a mano sobre algo que se ve en la toma de esta palabra"
                onClick={() => onMark(single.id, coverOf(single.id)?.shows || single.text)}
              >
                Círculo acá
              </button>
            )}
            <button
              type="button"
              className="ml-auto text-xs text-ink-dim hover:text-ink"
              onClick={() => {
                setPicking(false);
                onSelect(null);
              }}
            >
              Soltar
            </button>
            {touched.map((c) => (
              <span key={c.index} className="basis-full text-xs text-ink-dim">
                <span className="timecode text-tally-green">{c.ref}</span> encima: {c.shows}
                {c.related && " (algo relacionado, no lo mismo)"}
              </span>
            ))}
          </>
        ) : (
          <span className="text-ink-faint">Nada elegido.</span>
        )}
      </div>

      {picking && range && allKept && (
        <section aria-label="Tomas de apoyo" className="flex flex-col gap-2">
          <p className="text-xs text-ink-dim">
            Elegí qué se ve sobre esas palabras (la voz sigue). Arranca donde empieza ese momento.
          </p>
          <ul className="grid grid-cols-[repeat(auto-fill,minmax(9rem,1fr))] gap-2">
            {view.moments.map((moment) => (
              <li key={moment.id}>
                <button
                  type="button"
                  onClick={() => {
                    onCover(range, moment.id);
                    setPicking(false);
                  }}
                  className="flex w-full flex-col gap-1 rounded-sm border border-bezel p-1.5 text-left text-xs hover:bg-panel-raised"
                >
                  {moment.thumb ? (
                    // biome-ignore lint/performance/noImgElement: a kept frame of the edit, served by the panel
                    <img
                      src={moment.thumb}
                      alt=""
                      loading="lazy"
                      className="aspect-video w-full rounded-sm bg-panel object-cover"
                    />
                  ) : null}
                  <span className="timecode text-tally-green">{moment.ref}</span>
                  <span className="line-clamp-3 text-ink">{moment.shows}</span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      <ol className="divide-y divide-bezel rounded-md border border-bezel bg-panel">
        {view.phrases.map((phrase, i) => {
          const recording = view.recordings[phrase.recording];
          const opens =
            view.recordings.length > 1 && view.phrases[i - 1]?.recording !== phrase.recording;
          const kept = phrase.words.some((w) => w.kept);
          const start = phrase.words.find((w) => w.frame !== null)?.frame ?? null;
          return (
            <Fragment key={phrase.first}>
              {opens && (
                <li className="plate-text bg-panel-raised px-4 py-2 text-ink-dim">
                  Grabación {phrase.recording + 1} · {recording?.ref}
                </li>
              )}
              <li className="grid grid-cols-[3rem_minmax(0,1fr)_auto] items-start gap-3 px-4 py-2.5 text-sm">
                <button
                  type="button"
                  className="timecode text-left text-xs leading-6 text-ink-faint hover:text-ink disabled:hover:text-ink-faint"
                  onClick={() => play(start)}
                  disabled={start === null}
                  title={start === null ? "No está en el video" : "Escuchar desde acá"}
                >
                  {phrase.at}
                </button>
                <span className="flex flex-wrap gap-x-1 leading-6">
                  {phrase.words.map((word) => {
                    const chosen =
                      range !== null && word.id >= range.first && word.id <= range.last;
                    const cover = coverOf(word.id);
                    return (
                      <span key={word.id} className="contents">
                        {word.id === beat && (
                          <span
                            className="self-center rounded-sm bg-panel-raised px-1 text-[10px] text-ink-dim"
                            title="Acá entra el ritmo de la música"
                          >
                            ritmo
                          </span>
                        )}
                        {word.id === silence?.first && (
                          <span
                            className="self-center rounded-sm bg-panel-raised px-1 text-[10px] text-ink-dim"
                            title="Desde acá, sin música hasta el pedazo siguiente"
                          >
                            silencio
                          </span>
                        )}
                        {signAt(plan, word.id) && (
                          <span
                            className="self-center rounded-sm bg-tally-amber/20 px-1 text-[10px] text-tally-amber"
                            title={`Cartel: ${signAt(plan, word.id)?.text}`}
                          >
                            cartel
                          </span>
                        )}
                        {plan.labels?.some((l) => l.at === word.id) && (
                          <span
                            className="self-center rounded-sm bg-tally-amber/20 px-1 text-[10px] text-tally-amber"
                            title={`Texto: ${plan.labels.find((l) => l.at === word.id)?.text}`}
                          >
                            texto
                          </span>
                        )}
                        {plan.effects?.some((e) => e.at === word.id) && (
                          <span
                            className="self-center rounded-sm bg-panel-raised px-1 text-[10px] text-ink-dim"
                            title="Acá hay una transición o un efecto"
                          >
                            efecto
                          </span>
                        )}
                        {plan.camera?.some((m) => m.at === word.id) && (
                          <span
                            className="self-center rounded-sm bg-panel-raised px-1 text-[10px] text-ink-dim"
                            title="Acá se mueve la cámara"
                          >
                            cámara
                          </span>
                        )}
                        {bigAt(plan, word.id) && (
                          <span
                            className="self-center rounded-sm bg-tally-amber/20 px-1 text-[10px] text-tally-amber"
                            title={`Palabra gigante: ${bigAt(plan, word.id)?.text}`}
                          >
                            gigante
                          </span>
                        )}
                        {view.player.style === "sober" && plan.logoAt === word.id && (
                          <span
                            className="self-center rounded-sm bg-tally-amber/20 px-1 text-[10px] text-tally-amber"
                            title="El logo aparece al lado de la cara"
                          >
                            logo
                          </span>
                        )}
                        {(plan.compare?.a.at === word.id ||
                          plan.compare?.b.at === word.id ||
                          plan.compare?.versus === word.id) && (
                          <span
                            className="self-center rounded-sm bg-tally-amber/20 px-1 text-[10px] text-tally-amber"
                            title="Comparación"
                          >
                            {plan.compare?.versus === word.id
                              ? "≠"
                              : plan.compare?.a.at === word.id
                                ? "tarjeta 1"
                                : "tarjeta 2"}
                          </span>
                        )}
                        {plan.mark?.at === word.id && (
                          <span
                            className="self-center rounded-sm bg-tally-amber/20 px-1 text-[10px] text-tally-amber"
                            title={`Círculo sobre ${plan.mark.what}`}
                          >
                            círculo
                          </span>
                        )}
                        {stepAt(plan, word.id) && (
                          <span
                            className="self-center rounded-sm bg-tally-amber/20 px-1 text-[10px] text-tally-amber"
                            title={`Paso: ${stepAt(plan, word.id)?.text}`}
                          >
                            paso
                          </span>
                        )}
                        {cover?.first === word.id && (
                          <span
                            className="timecode self-center text-[10px] text-tally-green"
                            title={`Toma ${cover.ref}: ${cover.shows}`}
                          >
                            {cover.ref}
                          </span>
                        )}
                        <button
                          type="button"
                          aria-pressed={chosen}
                          onClick={(e) => pick(word, e.shiftKey)}
                          title={word.text !== word.heard ? `Se oyó «${word.heard}»` : undefined}
                          className={[
                            "rounded-sm px-0.5",
                            word.kept ? "text-ink" : "text-ink-faint line-through",
                            word.strong
                              ? "font-semibold underline decoration-2 underline-offset-4"
                              : "",
                            word.text !== word.heard ? "decoration-dotted" : "",
                            chosen
                              ? "bg-tally-amber/25"
                              : cover
                                ? "bg-tally-green/10 hover:bg-panel-raised"
                                : "hover:bg-panel-raised",
                            word.id === spoken ? "outline outline-1 outline-tally-amber" : "",
                          ].join(" ")}
                        >
                          {word.text}
                        </button>
                      </span>
                    );
                  })}
                </span>
                <button
                  type="button"
                  className="text-xs text-ink-dim hover:text-ink"
                  onClick={() => {
                    const whole = wholePhrase(phrase.first);
                    if (whole) onKeep(whole, !kept);
                  }}
                >
                  {kept ? "Sacar la frase" : "Recuperar"}
                </button>
              </li>
            </Fragment>
          );
        })}
      </ol>
    </PanelSection>
  );
}

function Doubts({ doubts }: { doubts: string[] }) {
  if (doubts.length === 0) return null;
  return (
    <section aria-labelledby="doubts-heading" className="flex flex-col gap-2">
      <h3
        id="doubts-heading"
        className="flex items-center gap-2 text-sm font-medium text-tally-amber"
      >
        <TriangleAlert size={15} aria-hidden />
        Para revisar
      </h3>
      <ul className="flex flex-col gap-1 text-sm text-ink">
        {doubts.map((doubt) => (
          <li key={doubt}>{doubt}</li>
        ))}
      </ul>
    </section>
  );
}

function Removed({ removed }: { removed: string[] }) {
  if (removed.length === 0) return null;
  return (
    <PanelSection title="Lo que sacó la IA">
      <ul className="flex list-disc flex-col gap-1 pl-5 text-sm text-ink">
        {removed.map((reason) => (
          <li key={reason}>{reason}</li>
        ))}
      </ul>
    </PanelSection>
  );
}

/** On a phone: watch the cut, read what stayed and ask the AI. */
function CameraPhone({
  editId,
  view,
  playerRef,
}: {
  editId: string;
  view: CameraCutView;
  playerRef: RefObject<PlayerRef | null>;
}) {
  return (
    <div className="flex flex-col gap-6">
      <CameraPlayer view={view} playerRef={playerRef} />
      <Doubts doubts={view.doubts} />
      <section aria-labelledby="kept-heading" className="flex flex-col gap-2">
        <h3 id="kept-heading" className="studio-heading">
          Lo que quedó
        </h3>
        <p className="text-sm text-ink-dim">{view.idea}</p>
        {view.request && <AskedOfAi work="camera" text={view.request} />}
        <ol className="divide-y divide-bezel rounded-md border border-bezel bg-panel">
          {view.lines.map((line) => (
            <li key={line.frame}>
              <button
                type="button"
                onClick={() => {
                  playerRef.current?.seekTo(line.frame);
                  playerRef.current?.play();
                }}
                className="grid w-full grid-cols-[3rem_minmax(0,1fr)] gap-3 px-4 py-2.5 text-left text-sm hover:bg-panel-raised"
              >
                <span className="timecode text-xs leading-5 text-ink-faint">{line.at}</span>
                <span className="flex flex-col gap-1">
                  <span className="text-ink">{line.text}</span>
                  {line.covers.map((cover) => (
                    <span key={cover.words} className="text-xs text-ink-dim">
                      <span className="timecode">{cover.ref}</span> en «{cover.words}»:{" "}
                      {cover.shows}
                      {cover.related && " (algo relacionado, no lo mismo)"}
                    </span>
                  ))}
                </span>
              </button>
            </li>
          ))}
        </ol>
      </section>
      <AskAi
        editId={editId}
        dirty={false}
        placeholder="Ej.: más corto, sacá la parte del precio y dejá la segunda vez que explica el logo."
      />
      <Removed removed={view.removed} />
      <p className="text-sm text-ink-dim">
        Para cambiar el corte a mano (sacar o recuperar frases, corregir palabras), abrilo en la
        computadora.
      </p>
    </div>
  );
}

/** What the person told the editor while recording, and whether it was done (ADR 0053, D1). */
function Orders({ orders }: { orders: NonNullable<CameraPlanDoc["orders"]> }) {
  if (orders.length === 0) return null;
  return (
    <PanelSection title="Lo que pediste en la grabación">
      <ul className="flex flex-col gap-2 text-sm text-ink">
        {orders.map((order) => (
          <li key={`${order.first}-${order.last}`} className="flex gap-2">
            {order.done ? (
              <Check size={15} aria-label="Hecho" className="mt-0.5 shrink-0 text-tally-green" />
            ) : (
              <X size={15} aria-label="No se pudo" className="mt-0.5 shrink-0 text-tally-amber" />
            )}
            <span>
              <span className="font-medium">{order.asked}.</span>{" "}
              <span className="text-ink-dim">{order.how}</span>
            </span>
          </li>
        ))}
      </ul>
    </PanelSection>
  );
}
