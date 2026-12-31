"use client";

import {
  addBig,
  addDemo,
  addScene,
  addSign,
  addStep,
  beatWord,
  CAMERA_BIG_WORDS,
  CAMERA_BIGS_MAX,
  CAMERA_CARD_MAX,
  CAMERA_EFFECT_LABELS,
  CAMERA_LABELS_MAX,
  CAMERA_MOTION_LABELS,
  CAMERA_MOVEMENT_LABELS,
  CAMERA_MOVES_MAX,
  CAMERA_STEP_MAX,
  CAMERA_STEPS_MAX,
  CAMERA_STYLE_LABELS,
  CAMERA_TEXT_MAX,
  CAMERA_TRANSITION_LABELS,
  CAMERA_TYPE_LABELS,
  type CameraDemo,
  type CameraEffectKind,
  type CameraFace,
  type CameraMotion,
  type CameraMovementChoice,
  type CameraPlanDoc,
  type CameraReviewDoc,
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
  canBeforeAfter,
  checkCameraEffects,
  coverDrift,
  DEFAULT_MARK_SIZE,
  DEMO_LABELS,
  EDIT_FPS,
  endsWithBrand,
  faceInVideo,
  isTransition,
  keptSilence,
  MUSIC_TRACK_LABELS,
  type MusicTrack,
  marksTitle,
  musicTrackSchema,
  PANEL_KIND_LABELS,
  type PanelSceneKind,
  personAt,
  phraseRange,
  placeEffectOn,
  pointInTake,
  removeCompare,
  removeCovers,
  removeItem,
  removeMark,
  removeStep,
  SOUND_KIT_LABELS,
  type SoundKit,
  SPELLING_MAX,
  setBeat,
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
  setHookBehind,
  setLogoAt,
  setMark,
  setMarkBox,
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
import { Check, Crosshair, TriangleAlert, Undo2, X } from "lucide-react";
import {
  Fragment,
  type ReactNode,
  type RefObject,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  useTransition,
} from "react";
import { createPortal } from "react-dom";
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
import { type BrandLook, BrandLookRow } from "./brand-look";
import { AddPicture, PictureAsks, PicturesRefresh, usePictures } from "./camera-asks";
import { PickedPanel, PlaceHandle, pickedIn } from "./camera-inspector";
import {
  CameraLibrary,
  EffectLibrary,
  MomentLibrary,
  Placed,
  type Row,
  TextLibrary,
  type TextPreset,
} from "./camera-library";
import { PanelLibrary, PanelWhole, sceneAt } from "./camera-panel";
import { CameraTimeline, type Picked } from "./camera-timeline";
import { CameraBar, type CameraTool, CameraWorkspace, Fold } from "./camera-workspace";
import { type BrandColor, ColorControls } from "./color-panel";
import { CutReview } from "./cut-review";
import { BackToUploadButton, DiscardEditButton } from "./edit-controls";
import { AskAi, PanelSection, Slider, Toggle } from "./edit-panels";
import { StudioPlayer } from "./edit-player";
import type { EditorMessage } from "./editor-model";
import { useCameraSound } from "./use-camera-sound";
import { useInMemory, usePlayerFrame, useWide } from "./use-editor-hooks";
import { useHistory } from "./use-history";

// An on-camera cut (ADR 0037, C2 and C3): it plays with the recording's own voice, the takes over it
// and the captions word by word. On a computer it is changed from its text: take words out or bring
// them back, write one another way and mark the strong one; «Guardar» keeps a version. On a phone,
// it is watched and changed by asking the AI.

const seconds = (n: number) => n.toFixed(1).replace(".", ",");

type Selection = { anchor: number; focus: number } | null;

export function CameraCut({
  editId,
  name,
  source,
  brandColor = null,
  brandLook = null,
  review = null,
  about = null,
}: {
  editId: string;
  name: string;
  source: CameraCutSource;
  brandColor?: BrandColor | null;
  brandLook?: BrandLook | null;
  /** What the check found in this cut (ADR 0051). */
  review?: CameraReviewDoc | null;
  /** What was asked for, with its notices: the editor covers the page that has it. */
  about?: ReactNode;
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
  const [tool, setTool] = useState<CameraTool | null>("script");
  /** Where, on the right, the transcript shows what can be done with the chosen words. */
  const [wordsPanel, setWordsPanel] = useState<HTMLDivElement | null>(null);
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
      } else if (!ctrl && key === " ") {
        event.preventDefault();
        playerRef.current?.toggle();
      } else if (!ctrl && (key === "arrowleft" || key === "arrowright")) {
        // On a block of the timeline they move it, and it says so.
        if (event.defaultPrevented) return;
        event.preventDefault();
        const step = (event.shiftKey ? EDIT_FPS : 1) * (key === "arrowleft" ? -1 : 1);
        const player = playerRef.current;
        player?.pause();
        player?.seekTo(Math.max(0, (player.getCurrentFrame() ?? 0) + step));
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // What the AI asked to be shown, uploaded from here (ADR 0054).
  const pictures = usePictures({
    editId,
    source,
    plan,
    words: bare?.phrases.flatMap((p) => p.words) ?? [],
    onChange: change,
    onDone: (at, fits) => {
      if (!fits) {
        setMessage({
          tone: "error",
          text: "La imagen ya está, pero no entró sola: ponela desde «Panel».",
        });
        return;
      }
      setPicked({ kind: "scene", at });
      setSelection(null);
      playerRef.current?.pause();
      playerRef.current?.seekTo((frameOfWord(at) ?? 0) + 20);
      setMessage({ tone: "ok", text: "La imagen ya está en el panel." });
    },
  });
  const leaving = dirty || pictures.busy;

  // Leaving with unsaved changes asks first.
  useEffect(() => {
    if (!leaving) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [leaving]);

  if (!view) {
    return (
      <p className="text-sm text-tally-red">
        Falta la grabación de este corte. Volvé a subirla o pedile a la IA un corte nuevo.
      </p>
    );
  }
  if (wide === null) return <div className="h-96" aria-busy />;
  if (!wide)
    return <CameraPhone editId={editId} view={view} playerRef={playerRef} review={review} />;

  const captions = cameraCaptionsOf(plan, source.edit.format);
  const clips = source.catalog.clips;
  const effectProblems = checkCameraEffects(plan, source.transcript, clips);
  const unseen = (at: number) => {
    const index = plan.effects?.findIndex((e) => e.at === at) ?? -1;
    const problem = effectProblems.find((p) => p.effect === index);
    return problem ? problem.message.replace(/^.*?\): /, "") : null;
  };
  const shownPick = pickedIn(plan, picked) ? picked : null;
  const kept = view.phrases.flatMap((p) => p.words).filter((w) => w.frame !== null);

  /** The word things are added on: the first chosen one or, without any, the one under the cursor. */
  const here = () =>
    (range && kept.find((w) => w.id >= range.first && w.id <= range.last)?.id) ??
    spokenWord(view.phrases, playerRef.current?.getCurrentFrame() ?? 0) ??
    kept[0]?.id ??
    null;

  /** Picks something and goes where it is seen: a little in, once it has arrived. */
  const pick = (item: NonNullable<Picked>) => {
    setPicked(item);
    setSelection(null);
    playerRef.current?.pause();
    playerRef.current?.seekTo(item.kind === "hook" ? 10 : (frameOfWord(item.at) ?? 0) + 8);
  };
  /** Adds something and leaves it picked, to be adjusted on the right. */
  const add = (item: NonNullable<Picked>, next: CameraPlanDoc) => {
    if (next === plan) {
      setMessage({ tone: "error", text: "Ahí no entra otro: ya está el máximo." });
      return;
    }
    change(() => next);
    pick(item);
  };
  const addText = (preset: TextPreset) => {
    const at = here();
    if (at === null) return;
    const said = (kept.find((w) => w.id === at)?.text ?? "").replace(/[.,;:!?¿¡]+/g, "");
    const name = said.charAt(0).toUpperCase() + said.slice(1);
    if (preset === "big") add({ kind: "big", at }, addBig(plan, at, said));
    if (preset === "sign") {
      const count = (plan.signs ?? []).filter((s) => s.at < at).length;
      add({ kind: "sign", at }, addSign(plan, at, `${count + 1}. ${name}`));
    }
    if (preset === "label") {
      // One that is already on that word is picked, not changed.
      if (plan.labels?.some((l) => l.at === at)) pick({ kind: "label", at });
      else add({ kind: "label", at }, setCameraLabel(plan, at, { text: "Tu texto" }));
    }
    if (preset === "step") change((p) => addStep(p, at, name));
  };
  /** A transition goes on the change nearest to the cursor; a hit, on the word. */
  const addEffect = (kind: CameraEffectKind) => {
    const at = here();
    if (at === null) return;
    const from = frameOfWord(at) ?? 0;
    const far = (id: number) => Math.abs((frameOfWord(id) ?? Number.POSITIVE_INFINITY) - from);
    const places = isTransition(kind)
      ? [...plan.pieces, ...plan.covers].map((p) => p.first).sort((a, b) => far(a) - far(b))
      : kept.filter((w) => w.id >= at).map((w) => w.id);
    const place = places
      .slice(0, 12)
      .find(
        (id) =>
          checkCameraEffects(
            { ...plan, effects: [{ at: id, kind, why: "" }] },
            source.transcript,
            clips,
          ).length === 0,
      );
    if (place === undefined) {
      setMessage({ tone: "error", text: "Cerca del cursor no hay un lugar donde se vea." });
      return;
    }
    add({ kind: "effect", at: place }, setCameraEffect(plan, place, kind));
  };
  const addZoom = (zoom: number) => {
    const at = here();
    if (at !== null) add({ kind: "camera", at }, setCameraMove(plan, at, { zoom }));
  };
  const cover = (words: { first: number; last: number }, moment: string) => {
    const result = setCover(plan, source.catalog, words, moment);
    if (!result.ok) {
      setMessage({ tone: "error", text: result.message });
      return;
    }
    change(() => result.plan);
    pick({ kind: "cover", at: Math.min(words.first, words.last) });
  };
  /** A take from a word on, for some two and a half seconds. */
  const coverFrom = (moment: string, at: number | null) => {
    if (at === null) return;
    const from = frameOfWord(at) ?? 0;
    const during = kept.filter((w) => w.id >= at && (w.frame ?? 0) < from + 2.5 * EDIT_FPS);
    cover({ first: at, last: during.at(-1)?.id ?? at }, moment);
  };

  /** A scene of the panel from the word under the cursor on, with what is said there. */
  const addToPanel = (kind: PanelSceneKind) => {
    const at = here();
    const scene = at === null ? null : sceneAt(kind, kept, at, plan, source.catalog);
    const next = scene && addScene(plan, scene);
    if (!scene || !next || next === plan) {
      setMessage({ tone: "error", text: "Ahí no entra: ya hay una escena o queda poco dicho." });
      return;
    }
    add({ kind: "scene", at: scene.at }, next);
  };
  const addShown = (kind: CameraDemo["kind"]) => {
    const at = here();
    if (at === null) return;
    const until = kept.filter((w) => w.id >= at && (w.frame ?? 0) < (frameOfWord(at) ?? 0) + 40);
    add({ kind: "demo", at }, addDemo(plan, { at, until: until.at(-1)?.id ?? at, kind }));
  };

  const second = (at: number) => (frameOfWord(at) ?? 0) / EDIT_FPS;
  const inVideo = (row: Row) => row.item.kind === "hook" || frameOfWord(row.item.at) !== null;
  const behindShown = (at: number) => view.player.behind.some((b) => b.at === at);
  const texts: Row[] = [
    ...(plan.big ?? []).map(({ at, text }) => ({
      item: { kind: "big" as const, at },
      second: second(at),
      text,
      problem: behindShown(at) ? null : "ahí hay una toma u otro texto",
    })),
    ...(plan.signs ?? []).map(({ at, text }) => ({
      item: { kind: "sign" as const, at },
      second: second(at),
      text,
    })),
    ...(plan.labels ?? []).map(({ at, text }) => ({
      item: { kind: "label" as const, at },
      second: second(at),
      text,
    })),
    ...(plan.graphics ?? []).map(({ at, why, shows }) => ({
      item: { kind: "graphic" as const, at },
      second: second(at),
      text: `Gráfico: ${why || shows}`,
      problem: view.player.graphics?.some((g) => g.at === at) ? null : "no entra en el cuadro",
    })),
  ].filter(inVideo);
  const scenes: Row[] = [
    ...(plan.panel?.scenes ?? []).map(({ at, kind, title, items }) => ({
      item: { kind: "scene" as const, at },
      second: second(at),
      text:
        [title, ...items.map((i) => i.text)].filter(Boolean).join(" · ") ||
        PANEL_KIND_LABELS[kind].name,
      problem: view.player.panel?.scenes.some((s) => s.at === at)
        ? null
        : "va en un video vertical, con tu cara a la vista y al menos un segundo",
    })),
    ...(plan.demos ?? []).map(({ at, kind }) => ({
      item: { kind: "demo" as const, at },
      second: second(at),
      text: DEMO_LABELS[kind].name,
    })),
  ].filter(inVideo);
  const effects: Row[] = [
    ...(plan.effects ?? []).map(({ at, kind }) => ({
      item: { kind: "effect" as const, at },
      second: second(at),
      text: CAMERA_EFFECT_LABELS[kind].name,
      problem: unseen(at),
    })),
    ...(plan.camera ?? []).map(({ at, zoom }) => ({
      item: { kind: "camera" as const, at },
      second: second(at),
      text: zoom === 1 ? "Cámara abierta" : `Cámara ${String(zoom).replace(".", ",")}×`,
    })),
  ].filter(inVideo);

  const script = (
    <TranscriptEditor
      view={view}
      plan={plan}
      range={range}
      wordsPanel={wordsPanel}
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
      onCover={cover}
      onUncover={(r) => change((p) => removeCovers(p, r))}
      onSplit={(at, split) => change((p) => setCoverSplit(p, at, split))}
      onSign={(at, text) => add({ kind: "sign", at }, addSign(plan, at, text))}
      onBig={(at, text) => add({ kind: "big", at }, addBig(plan, at, text))}
      onLogo={(at) => change((p) => setLogoAt(p, at))}
      onCamera={(at) => add({ kind: "camera", at }, setCameraMove(plan, at, {}))}
      onLabel={(at, text) => add({ kind: "label", at }, setCameraLabel(plan, at, { text }))}
      onEffect={(at) =>
        add({ kind: "effect", at }, placeEffectOn(plan, source.transcript, clips, at))
      }
      onStep={(at, text) => change((p) => addStep(p, at, text))}
      onCompare={(cards) => change((p) => setCompare(p, source.catalog, cards))}
      onMark={(at, what) => change((p) => setMark(p, at, what))}
      onVersus={(at) => change((p) => setVersus(p, at))}
      onBeat={(id) => change((p) => setBeat(p, id))}
      onSilence={(r) => change((p) => setSilence(p, r))}
    />
  );

  const asks = (
    <PictureAsks plan={plan} pictures={pictures} placeOf={placeOf} onGo={goTo} onChange={change} />
  );
  const panels: Record<CameraTool, ReactNode> = {
    script,
    material: (
      <>
        <MomentLibrary moments={view.moments} onAdd={(moment) => coverFrom(moment, here())} />
        <BackToUploadButton editId={editId} label="Sumar más material" />
      </>
    ),
    texts: (
      <>
        <TextLibrary onAdd={addText} />
        <Placed rows={texts} picked={shownPick} onPick={pick} />
        <Texts
          view={view}
          plan={plan}
          hasLogo={
            source.brand.logo !== null || source.assets.some((a) => a.kind === "logo" && a.ready)
          }
          playerRef={playerRef}
          onText={(text, value) => change((p) => setCameraText(p, text, value), `text-${text}`)}
          onHookBehind={(on) => change((p) => setHookBehind(p, on))}
          onClosingOver={(closingOver) => change((p) => ({ ...p, closingOver }))}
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
      </>
    ),
    panel: (
      <>
        <Placed rows={scenes} picked={shownPick} onPick={pick} />
        {asks}
        <AddPicture pictures={pictures} plan={plan} here={here} />
        <PanelLibrary hasMoments={view.moments.length > 0} onScene={addToPanel} onDemo={addShown} />
        <PanelWhole plan={plan} onChange={change} />
      </>
    ),
    effects: (
      <>
        <Placed rows={effects} picked={shownPick} onPick={pick} />
        {plan.effects ? (
          <EffectLibrary onAdd={addEffect} />
        ) : (
          <PanelSection title="Transición">
            <TransitionChoice
              transition={plan.transition ?? "none"}
              times={view.player.transitions?.length ?? 0}
              onChange={(transition) => change((p) => setCameraTransition(p, transition))}
            />
          </PanelSection>
        )}
        <PanelSection title="Cámara">
          {plan.camera ? (
            <CameraLibrary onAdd={addZoom} />
          ) : (
            <MovementChoice
              movement={plan.movement ?? "none"}
              parts={view.player.movements?.length ?? 0}
              onChange={(movement) => change((p) => setCameraMovement(p, movement))}
            />
          )}
        </PanelSection>
      </>
    ),
    audio: (
      <SoundPanel
        view={view}
        plan={plan}
        playerRef={playerRef}
        onChange={(change, merge) => changeSound(change, merge)}
      />
    ),
    captions: (
      <PanelSection title="Subtítulos">
        <Toggle
          checked={captions.show}
          onChange={(show) => change((p) => ({ ...p, captions: { ...captions, show } }))}
        >
          Mostrar los subtítulos
        </Toggle>
        {captions.show && (
          <CaptionControls
            captions={captions}
            onChange={(next, merge) => change((p) => ({ ...p, captions: next }), merge)}
          />
        )}
      </PanelSection>
    ),
    style: (
      <>
        <PanelSection title="Estilo">
          <StyleChoice
            style={view.player.style}
            onChange={(style) => change((p) => setCameraStyle(p, style))}
          />
        </PanelSection>
        <PanelSection title="Letras">
          <TypeChoice
            type={view.player.type}
            onChange={(type) => change((p) => setCameraType(p, type))}
          />
          <MotionChoice
            motion={view.player.motion}
            onChange={(motion) => change((p) => setCameraMotion(p, motion))}
          />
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
        {brandLook && (
          <PanelSection title={`Estilo de ${brandLook.name}`}>
            <BrandLookRow editId={editId} brand={brandLook} current={cameraLookOf(plan)} />
          </PanelSection>
        )}
        {view.player.people.some((p) => p.face) && (
          <Fold title="Encuadre de la cara">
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
            <button
              type="button"
              className={
                marking === "face" ? "studio-primary h-8 w-fit" : "studio-secondary h-8 w-fit"
              }
              aria-pressed={marking === "face"}
              onClick={() => setMarking((m) => (m === "face" ? null : "face"))}
            >
              <Crosshair size={15} aria-hidden />
              {marking === "face" ? "Listo" : "Marcar dónde está la cara"}
            </button>
            {marking === "face" && (
              <p className="text-xs text-ink-dim">Tocá la cara en el video.</p>
            )}
          </Fold>
        )}
        {plan.look && (
          <Fold title="Por qué la IA eligió este estilo">
            <LookReason plan={plan} />
          </Fold>
        )}
      </>
    ),
    ai: (
      <>
        <AskAi
          editId={editId}
          dirty={dirty}
          placeholder="Ej.: más corto, y sacá la parte del precio."
        />
        {view.request && <AskedOfAi work="camera" text={view.request} />}
        <Doubts doubts={view.doubts} />
        {review && <CutReview review={review} />}
        {(plan.orders ?? []).length > 0 && (
          <Fold title="Lo que pediste en la grabación">
            <Orders orders={plan.orders ?? []} />
          </Fold>
        )}
        {view.removed.length > 0 && (
          <Fold title="Lo que sacó del corte">
            <Removed removed={view.removed} />
          </Fold>
        )}
      </>
    ),
  };

  return (
    <CameraWorkspace
      tool={tool}
      onTool={setTool}
      panels={panels}
      bar={
        <CameraBar
          editId={editId}
          name={name}
          seconds={seconds(view.seconds)}
          version={saved.version}
          dirty={dirty}
          saving={saving}
          message={message}
          warnings={view.problems.length}
          onWarnings={() => {
            setPicked(null);
            setSelection(null);
          }}
          canUndo={history.canUndo}
          canRedo={history.canRedo}
          onUndo={history.undo}
          onRedo={history.redo}
          onSave={save}
          vertical={canBeforeAfter(source.edit.format)}
          beforeAfter={saved.plan.beforeAfter ?? null}
        />
      }
      player={
        <CameraPlayer
          fill
          view={view}
          playerRef={playerRef}
          overlay={<PlaceHandle view={view} picked={shownPick} onChange={change} />}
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
      }
      inspector={
        <>
          <PicturesRefresh pictures={pictures} />
          <div ref={setWordsPanel} className={shownPick || !range ? "hidden" : ""} />
          {shownPick && (
            <PickedPanel
              plan={plan}
              view={view}
              catalog={source.catalog}
              picked={shownPick}
              placeOf={placeOf}
              unseen={unseen}
              onGo={goTo}
              onChange={change}
              onRemove={removePicked}
            />
          )}
          {!shownPick && !range && (
            <>
              <p className="text-sm text-ink-dim">
                Tocá una palabra, o algo de la línea de tiempo, para cambiarlo acá.
              </p>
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
              {tool !== "panel" && asks}
              {about}
              <Fold title="Versiones y descartar">
                <CameraVersions
                  versions={source.versions}
                  current={saved.version}
                  disabled={saving || dirty}
                  onRestore={restore}
                />
                <DiscardEditButton editId={editId} />
              </Fold>
            </>
          )}
        </>
      }
      timeline={
        <CameraTimeline
          view={view}
          plan={plan}
          source={source}
          playerRef={playerRef}
          range={range}
          picked={shownPick}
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
          onMoment={coverFrom}
        />
      }
    />
  );
}

function CameraPlayer({
  view,
  playerRef,
  marking = null,
  fill = false,
  overlay = null,
}: {
  view: CameraCutView;
  playerRef: RefObject<PlayerRef | null>;
  /**
   * While something is marked by touching the frame: the face (the recording as it is, without
   * takes) or the circle's place (on its take); without captions.
   */
  marking?: { kind: "face" | "mark"; onPoint: (point: CameraFace) => void } | null;
  /** As big as its box lets it (the workspace). */
  fill?: boolean;
  /** What goes on top while nothing is being marked. */
  overlay?: ReactNode;
}) {
  const { frame } = usePlayerFrame(playerRef);
  const face = personAt(view.player, frame)?.face ?? null;
  const kind = marking?.kind ?? null;
  const { base, people } = view.player;
  const local = useInMemory(
    people.map((p) => `${base}${p.src}`),
    playerRef,
  );
  const shown = useMemo(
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
  const props = useMemo(
    () => ({
      ...shown,
      people: shown.people.map((p) => ({ ...p, src: local.get(`${shown.base}${p.src}`) ?? p.src })),
    }),
    [shown, local],
  );
  return (
    <div className={fill ? "h-full min-h-0" : "flex flex-col gap-2"}>
      <StudioPlayer
        component={CameraVideo}
        props={props}
        frames={cameraVideoFrames(view.player)}
        size={cameraVideoSize(view.player.format)}
        playerRef={playerRef}
        fill={fill}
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
          ) : (
            overlay
          )
        }
      />
      {!fill && (
        <p className="text-sm text-ink-dim">
          Quedan {seconds(view.seconds)} s de los {seconds(view.recordingSeconds)} que grabaste.
        </p>
      )}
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
        {uploaded ? "La música que subiste" : "Música"}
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
                .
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
              ) : null}
            </div>
          )}
        </>
      )}
      <Toggle checked={sound.effects} onChange={(effects) => onChange({ effects })}>
        Efectos de sonido
      </Toggle>
      {sound.effects && (
        <SoundKitPicker kit={sound.kit ?? "classic"} onChange={(kit) => onChange({ kit })} />
      )}
      <Toggle checked={sound.takes} onChange={(takes) => onChange({ takes })}>
        Sonido de las tomas
      </Toggle>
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
            {style === value && (
              <span className="block text-xs text-ink-dim">{CAMERA_STYLE_LABELS[value].hint}</span>
            )}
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
  onHookBehind,
  onClosingOver,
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
  onHookBehind: (on: boolean) => void;
  onClosingOver: (on: boolean) => void;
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
    <PanelSection title="Comienzo y cierre">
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
        {(plan.openings ?? []).length > 0 && (
          <fieldset className="flex flex-col gap-1.5">
            <legend className="mb-1.5 text-xs text-ink-dim">Elegí con cuál empieza</legend>
            {(plan.openings ?? []).map(({ text, why }) => {
              const chosen = plan.hook === text;
              return (
                <button
                  key={text}
                  type="button"
                  aria-pressed={chosen}
                  onClick={() => {
                    onText("hook", text);
                    seek(10);
                  }}
                  className="rounded-sm bg-panel-raised px-3 py-2 text-left text-sm text-ink hover:bg-bezel aria-pressed:bg-bezel aria-pressed:ring-1 aria-pressed:ring-ink-dim"
                >
                  {text}
                  {why && <span className="block text-xs text-ink-dim">{why}</span>}
                </button>
              );
            })}
          </fieldset>
        )}
        <Toggle checked={plan.hookBehind ?? false} onChange={onHookBehind}>
          Detrás de la persona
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

      {(plan.steps ?? []).length > 0 && (
        <div className="flex flex-col gap-1.5">
          <span className="text-sm text-ink">Pasos</span>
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
          {(plan.steps ?? []).length < 3 && (
            <p className="text-xs text-tally-amber">Se ven desde los tres pasos.</p>
          )}
        </div>
      )}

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
          Frase del cierre
        </label>
        <input
          id={closingId}
          value={plan.closing ?? ""}
          maxLength={CAMERA_TEXT_MAX}
          placeholder="Sin frase del cierre"
          lang="es"
          onChange={(e) => onText("closing", e.currentTarget.value)}
          onFocus={() => seek(end === null ? null : end + 30)}
          className="studio-field h-9 text-sm"
        />
        <Toggle checked={plan.closingOver ?? false} onChange={onClosingOver}>
          Sobre vos, mientras terminás de hablar
        </Toggle>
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
  if (!mark) return null;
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
  if (!compare) return null;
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
  wordsPanel,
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
  /** Where what can be done with the chosen words is shown. */
  wordsPanel: HTMLElement | null;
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
  const [showOut, setShowOut] = useState(false);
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

  const phrases = view.phrases.filter(
    (p) =>
      showOut ||
      p.words.some((w) => w.kept) ||
      (range && p.words.some((w) => w.id >= range.first && w.id <= range.last)),
  );
  const left = view.phrases.length - view.phrases.filter((p) => p.words.some((w) => w.kept)).length;

  const actions = range && selected.length > 0 && (
    <PanelSection title={single ? "Palabra" : "Palabras"}>
      <p className="text-base leading-snug text-ink">«{selected.map((w) => w.text).join(" ")}»</p>
      <div className="flex flex-wrap gap-2">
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
      </div>
      <div className="flex flex-wrap gap-2">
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
      </div>
      <h4 className="studio-label">Agregar acá</h4>
      <div className="flex flex-wrap gap-2">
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
        {allKept &&
          selected.length <= CAMERA_BIG_WORDS &&
          (bigAt(plan, range.first) || (plan.big ?? []).length < CAMERA_BIGS_MAX) && (
            <button
              type="button"
              className="studio-secondary h-7 text-xs"
              title="Enorme, detrás de la persona, mientras lo dice"
              onClick={() =>
                onBig(range.first, selected.map((w) => w.text.replace(/[.,;:]+/g, "")).join(" "))
              }
            >
              {bigAt(plan, range.first) ? "Rehacer la palabra gigante" : "Palabra gigante"}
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
        {plan.effects && selected[0]?.kept && !plan.effects.some((e) => e.at === range.first) && (
          <button
            type="button"
            className="studio-secondary h-7 text-xs"
            title="Una transición si hay un corte en esta palabra; si no, un golpe de zoom. Se cambia en «Transiciones y efectos»"
            onClick={() => onEffect(range.first)}
          >
            Efecto acá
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
      </div>
      {touched.map((c) => (
        <span key={c.index} className="basis-full text-xs text-ink-dim">
          <span className="timecode text-tally-green">{c.ref}</span> encima: {c.shows}
          {c.related && " (algo relacionado, no lo mismo)"}
        </span>
      ))}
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
      <details>
        <summary className="cursor-pointer text-xs text-ink-dim hover:text-ink">Más</summary>
        <div className="flex flex-wrap gap-2 pt-2">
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
        </div>
      </details>
      <button
        type="button"
        className="w-fit text-xs text-ink-dim hover:text-ink"
        onClick={() => {
          setPicking(false);
          onSelect(null);
        }}
      >
        Soltar
      </button>
    </PanelSection>
  );

  return (
    <PanelSection title="Lo que se dice">
      <p className="text-xs text-ink-dim">Tocá una palabra; con Shift, un tramo.</p>
      {wordsPanel && createPortal(actions, wordsPanel)}

      <ol className="-mx-2 flex flex-col">
        {phrases.map((phrase, i) => {
          const recording = view.recordings[phrase.recording];
          const opens =
            view.recordings.length > 1 && phrases[i - 1]?.recording !== phrase.recording;
          const kept = phrase.words.some((w) => w.kept);
          const start = phrase.words.find((w) => w.frame !== null)?.frame ?? null;
          return (
            <Fragment key={phrase.first}>
              {opens && (
                <li className="plate-text px-2 pt-3 pb-1 text-ink-dim">
                  Grabación {phrase.recording + 1} · {recording?.ref}
                </li>
              )}
              <li className="group grid grid-cols-[2.25rem_minmax(0,1fr)_auto] items-start gap-2 rounded-sm px-2 py-1.5 text-sm hover:bg-console">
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
                    const marks = marksOn(plan, word.id, beat, silence?.first ?? null);
                    return (
                      <span key={word.id} className="contents">
                        {marks.length > 0 && (
                          <span
                            role="img"
                            aria-label={marks.join(", ")}
                            title={marks.join(" · ")}
                            className="size-1.5 self-center rounded-full bg-tally-amber"
                          />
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
                  className="rounded-sm p-1 text-ink-dim opacity-0 group-hover:opacity-100 hover:text-ink focus-visible:opacity-100"
                  aria-label={kept ? "Sacar la frase" : "Recuperar la frase"}
                  title={kept ? "Sacar la frase" : "Recuperar la frase"}
                  onClick={() => {
                    const whole = wholePhrase(phrase.first);
                    if (whole) onKeep(whole, !kept);
                  }}
                >
                  {kept ? <X size={14} aria-hidden /> : <Undo2 size={14} aria-hidden />}
                </button>
              </li>
            </Fragment>
          );
        })}
      </ol>
      {left > 0 && (
        <button
          type="button"
          className="w-fit text-xs text-ink-dim hover:text-ink"
          aria-expanded={showOut}
          onClick={() => setShowOut((s) => !s)}
        >
          {showOut ? "Ocultar lo que quedó afuera" : `Ver lo que quedó afuera (${left})`}
        </button>
      )}
    </PanelSection>
  );
}

/** What goes with a word, in words: a dot on the text, its names on hover. */
function marksOn(plan: CameraPlanDoc, id: number, beat: number | null, silence: number | null) {
  const { compare } = plan;
  const on = (list: readonly { at: number }[] | undefined) => list?.some((i) => i.at === id);
  return [
    bigAt(plan, id) && "Palabra gigante",
    signAt(plan, id) && "Cartel",
    on(plan.labels) && "Texto",
    on(plan.graphics) && "Gráfico",
    stepAt(plan, id) && "Paso",
    [compare?.a.at, compare?.b.at, compare?.versus].includes(id) && "Comparación",
    plan.mark?.at === id && "Círculo",
    on(plan.effects) && "Efecto",
    on(plan.camera) && "Cámara",
    cameraLookOf(plan).style === "sober" && plan.logoAt === id && "Logo",
    beat === id && "Entra el ritmo",
    silence === id && "Silencio",
  ].filter((name) => typeof name === "string");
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
  review,
}: {
  editId: string;
  view: CameraCutView;
  playerRef: RefObject<PlayerRef | null>;
  review: CameraReviewDoc | null;
}) {
  return (
    <div className="flex flex-col gap-6">
      {review && <CutReview review={review} />}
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
