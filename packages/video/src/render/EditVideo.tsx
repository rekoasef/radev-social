import "./edit-fonts";
import type { EditFormat, EditVoiceSource } from "@radev/core";
import { type CSSProperties, createContext, useContext, useEffect, useMemo, useState } from "react";
import {
  AbsoluteFill,
  Audio,
  Freeze,
  getRemotionEnvironment,
  Img,
  interpolate,
  OffthreadVideo,
  Sequence,
  spring,
  staticFile,
  useCurrentFrame,
  useDelayRender,
  useVideoConfig,
} from "remotion";
import { CENTER, editSceneFrames, motionZoom, sceneTextsFor } from "../edits/editor";
import { EDIT_FPS, EDIT_SIZE, type EditFraming, editFraming } from "../edits/framing";
import {
  duckFactor,
  FILTER_PRESETS,
  filterCss,
  sceneTails,
  sceneTransition,
  sceneVolume,
  speechWindows,
  TRANSITION_FRAMES,
} from "../edits/look";
import type { EditPlan, EditPlanScene, EditText } from "../edits/plan";
import {
  CAPTION_FONT_SIZE,
  captionAt,
  captionGroups,
  captionsOf,
  type EditCaptions,
  type EditVoiceTake,
  editVoiceTrack,
  voiceWindows,
} from "../edits/voice";

// Un video armado con el material del operador (ADR 0037). La misma composición la dibuja el
// reproductor del panel (en el navegador, con las copias livianas) y la renderiza el worker (con las
// de 1920 px): lo que se ve en el editor es lo que sale. Parte del aviso de la casa
// (`spikes/video-edit`): voz, subtítulos palabra por palabra y, de la marca, el color y la tipografía.

export type EditVideoAsset = {
  kind: "video" | "photo";
  /** Ruta relativa a `base` (o a la carpeta pública en el render). */
  src: string;
  width: number;
  height: number;
  /** Lo que dura la toma (null en fotos): una transición no pide más de lo que hay. */
  seconds: number | null;
};

export type EditVideoProps = {
  format: EditFormat;
  plan: Pick<EditPlan, "scenes" | "end" | "music" | "audio" | "captions">;
  /** Las tomas y fotos del plan, por su nombre corto (`v1`, `f2`). */
  assets: Record<string, EditVideoAsset>;
  /** La música subida (ruta como `src`), o null. */
  music: string | null;
  logo: string | null;
  /** El color de acento de la marca (`#rrggbb`) para carteles y el botón final; null: amarillo. */
  accent: string | null;
  /** La tipografía de títulos de la marca (familia CSS y peso); null: Hanken Grotesk. */
  font: { family: string; weight: number } | null;
  /** De dónde sale la voz (para saber si van subtítulos cuando el operador no eligió). */
  voiceSource: EditVoiceSource;
  /**
   * La voz hecha (sus audios, relativos como `src`), o null. Si ya no corresponde al relato, no
   * suena: el editor avisa que hay que generarla de nuevo.
   */
  voice: EditVoiceTake | null;
  /** Vacío en el render (`staticFile`); en el panel, la URL de la carpeta de la edición con `/`. */
  base: string;
};

const FONT = "'Hanken Grotesk Variable', sans-serif";

/** La tipografía de los textos: la de la marca (nunca más fina que 700, sobre video) o Hanken. */
type Look = { family: string; weight: number };
const LookContext = createContext<Look>({ family: FONT, weight: 900 });
const useLook = () => useContext(LookContext);

function lookOf(font: EditVideoProps["font"]): Look {
  if (!font) return { family: FONT, weight: 900 };
  return { family: `'${font.family}', ${FONT}`, weight: Math.max(700, font.weight) };
}

/**
 * En el render, espera a que la tipografía de la marca esté cargada antes de sacar cada cuadro. En
 * el reproductor no espera (carga sola; a lo sumo se ve un instante la de reemplazo).
 */
type FontLoader = { load(font: string): Promise<unknown> };

function useFontReady(look: Look) {
  const { delayRender, continueRender } = useDelayRender();
  const [handle] = useState(() =>
    getRemotionEnvironment().isRendering ? delayRender("Brand font") : null,
  );
  useEffect(() => {
    if (handle === null) return;
    const done = () => continueRender(handle);
    // The package has no DOM types: the composition only ever runs in a browser (Chrome or the panel).
    const fonts = (globalThis as { document?: { fonts?: FontLoader } }).document?.fonts;
    if (fonts) fonts.load(`${look.weight} 40px ${look.family}`).then(done, done);
    else done();
  }, [handle, look.family, look.weight, continueRender]);
}

const WARM = "#ffc857";
const SHADOW = "0 4px 32px rgba(0,0,0,0.8), 0 2px 8px rgba(0,0,0,0.75)";
const clamp = { extrapolateLeft: "clamp", extrapolateRight: "clamp" } as const;

/** Los cuadros del video entero. */
export const editVideoFrames = (plan: Pick<EditPlan, "scenes">) =>
  plan.scenes.reduce((sum, scene) => sum + editSceneFrames(scene), 0);

/** La música entra en 0,4 s y se va en el último segundo y medio. */
const musicFade = (frame: number, total: number) =>
  Math.max(0, Math.min(1, frame / (0.4 * EDIT_FPS), (total - frame) / (1.5 * EDIT_FPS)));

/**
 * Subtítulos palabra por palabra, como en la prueba de la casa: grupos de hasta 3 palabras, blancos
 * con sombra, y la que se está diciendo en el color de la marca.
 */
function Captions({
  groups,
  settings,
  accent,
}: {
  groups: ReturnType<typeof captionGroups>;
  settings: EditCaptions;
  accent: string;
}) {
  const look = useLook();
  const frame = useCurrentFrame();
  const { fps, width, height } = useVideoConfig();
  const unit = useUnit();
  const t = frame / fps;
  const group = captionAt(groups, t);
  if (!group) return null;
  return (
    <div
      style={{
        position: "absolute",
        left: width * 0.06,
        right: width * 0.06,
        top: settings.y * height,
        transform: "translateY(-50%)",
        display: "flex",
        justifyContent: "center",
        flexWrap: "wrap",
        gap: `0 ${20 * unit}px`,
        fontFamily: look.family,
        fontWeight: look.weight,
        fontSize: CAPTION_FONT_SIZE[settings.size] * unit,
        lineHeight: 1.15,
        textAlign: "center",
        textShadow: SHADOW,
      }}
    >
      {group.words.map((w) => (
        <span
          key={`${w.start}-${w.word}`}
          style={{ color: t >= w.start && t < w.end + 0.08 ? accent : "white" }}
        >
          {w.word}
        </span>
      ))}
    </div>
  );
}

/** A file of the edit (relative to `base`, or `staticFile` in the render), or an absolute URL. */
const resolve = (base: string, path: string) =>
  path.startsWith("/") ? path : base ? `${base}${path}` : staticFile(path);

function useIn(at = 0) {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  return spring({ frame: frame - at * fps, fps, config: { damping: 14, stiffness: 160 } });
}

const rise = (p: number, unit: number): CSSProperties => ({
  opacity: Math.min(1, p),
  transform: `translateY(${(1 - p) * 50 * unit}px)`,
});

/** La escala de los textos: 1 en un lado corto de 1080 px (los dos formatos). */
function useUnit() {
  const { width, height } = useVideoConfig();
  return Math.min(width, height) / 1080;
}

/** Negro o blanco, lo que se lea mejor sobre un color `#rrggbb`. */
export function readableOn(hex: string): string {
  const n = Number.parseInt(hex.slice(1, 7), 16);
  if (!/^#[0-9a-f]{6}$/i.test(hex) || Number.isNaN(n)) return "#1c1a16";
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((c) => {
    const v = c / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.4 ? "#1c1a16" : "#ffffff";
}

/** Un texto en pantalla: entra subiendo en `from` y se va con un fundido en `until`. */
function ScreenText({ text, accent, end }: { text: EditText; accent: string; end: number }) {
  const look = useLook();
  const frame = useCurrentFrame();
  const { fps, width, height } = useVideoConfig();
  const p = useIn(text.from);
  const unit = useUnit();
  const until = text.until === null ? end : Math.min(end, Math.round(text.until * fps));
  if (frame < Math.round(text.from * fps) || frame >= until) return null;
  const out = text.until === null ? 1 : interpolate(frame, [until - 6, until], [1, 0], clamp);
  const box: CSSProperties = {
    position: "absolute",
    left: text.x * width,
    top: text.y * height,
    maxWidth: width * 0.88,
    width: "max-content",
    textAlign: "center",
    fontFamily: look.family,
    textWrap: "balance",
    ...rise(p, unit),
    opacity: Math.min(1, p) * out,
    transform: `translate(-50%, -50%) translateY(${(1 - p) * 50 * unit}px)`,
  };
  if (text.style === "title") {
    const n = text.text.length;
    return (
      <div
        style={{
          ...box,
          fontWeight: look.weight,
          fontSize: (n <= 14 ? 132 : n <= 28 ? 104 : 84) * unit,
          lineHeight: 1.12,
          color: "white",
          textShadow: SHADOW,
        }}
      >
        {text.text}
      </div>
    );
  }
  if (text.style === "chip") {
    return (
      <div
        style={{
          ...box,
          fontWeight: Math.min(800, look.weight),
          fontSize: 62 * unit,
          lineHeight: 1.2,
          color: "#1c1a16",
          background: "rgba(255,255,255,0.94)",
          borderRadius: 999,
          padding: `${16 * unit}px ${48 * unit}px`,
          boxShadow: "0 12px 34px rgba(0,0,0,0.28)",
        }}
      >
        {text.text}
      </div>
    );
  }
  return (
    <div
      style={{
        ...box,
        fontWeight: Math.min(800, look.weight),
        fontSize: 58 * unit,
        lineHeight: 1.2,
        color: readableOn(accent),
        background: accent,
        borderRadius: 18 * unit,
        padding: `${20 * unit}px ${40 * unit}px`,
        boxShadow: "0 12px 34px rgba(0,0,0,0.3)",
      }}
    >
      {text.text}
    </div>
  );
}

function EndCard({
  title,
  cta,
  logo,
  accent,
}: {
  title: string;
  cta: string;
  logo: string | null;
  accent: string;
}) {
  const look = useLook();
  const veil = useIn(0.3);
  const head = useIn(0.45);
  const button = useIn(1.0);
  const unit = useUnit();
  const { height } = useVideoConfig();
  return (
    <AbsoluteFill style={{ alignItems: "center" }}>
      <AbsoluteFill
        style={{
          background:
            "linear-gradient(180deg, rgba(10,14,10,0.8), rgba(10,14,10,0.3) 60%, rgba(10,14,10,0.65))",
          opacity: veil,
        }}
      />
      {logo && (
        <Img
          src={logo}
          style={{
            ...rise(head, unit),
            position: "absolute",
            top: height * 0.08,
            maxWidth: 360 * unit,
            maxHeight: 200 * unit,
            objectFit: "contain",
          }}
        />
      )}
      <div
        style={{
          ...rise(head, unit),
          position: "absolute",
          top: height * (logo ? 0.24 : 0.17),
          left: 70 * unit,
          right: 70 * unit,
          textAlign: "center",
          fontFamily: look.family,
          fontWeight: look.weight,
          fontSize: 100 * unit,
          lineHeight: 1.1,
          color: "white",
          textShadow: SHADOW,
          textWrap: "balance",
        }}
      >
        {title}
      </div>
      {cta && (
        <div
          style={{
            ...rise(button, unit),
            position: "absolute",
            top: height * 0.66,
            fontFamily: look.family,
            fontWeight: look.weight,
            fontSize: 62 * unit,
            color: readableOn(accent),
            background: accent,
            borderRadius: 999,
            padding: `${26 * unit}px ${64 * unit}px`,
          }}
        >
          {cta}
        </div>
      )}
    </AbsoluteFill>
  );
}

/** La toma o la foto: llena el cuadro (recortada por `position`), o entera sobre una copia desenfocada. */
function Footage({
  asset,
  src,
  scene,
  framing,
  zoom,
  frames,
}: {
  asset: EditVideoAsset;
  src: string;
  scene: EditPlanScene;
  framing: EditFraming;
  zoom: number;
  /** The scene's own frames: after them (under the next scene's transition) it is silent. */
  frames: number;
}) {
  const { fps } = useVideoConfig();
  const volume = sceneVolume(scene);
  const { x, y } = scene.position ?? CENTER;
  const at = `${x * 100}% ${y * 100}%`;
  const cover: CSSProperties = {
    width: "100%",
    height: "100%",
    objectFit: "cover",
    objectPosition: at,
  };
  const media = (style: CSSProperties, sound: boolean) =>
    asset.kind === "photo" ? (
      <Img src={src} style={style} />
    ) : (
      <OffthreadVideo
        src={src}
        trimBefore={Math.round(scene.from * fps)}
        playbackRate={scene.speed ?? 1}
        muted={!sound}
        volume={sound ? (f: number) => (f < frames ? volume : 0) : 0}
        style={style}
      />
    );
  if (framing === "cover") {
    return media({ ...cover, transform: `scale(${zoom})`, transformOrigin: at }, scene.keepSound);
  }
  return (
    <>
      {media({ ...cover, filter: "blur(40px) brightness(0.6)", transform: "scale(1.2)" }, false)}
      <AbsoluteFill style={{ alignItems: "center", justifyContent: "center" }}>
        {media(
          { width: "100%", height: "100%", objectFit: "contain", transform: `scale(${zoom})` },
          scene.keepSound,
        )}
      </AbsoluteFill>
    </>
  );
}

/** How a scene comes in during its first frames (`sceneTransition`). */
function entrance(kind: ReturnType<typeof sceneTransition>, frame: number, width: number) {
  const t = interpolate(frame, [0, TRANSITION_FRAMES], [0, 1], {
    ...clamp,
    easing: (x) => 1 - (1 - x) ** 3,
  });
  switch (kind) {
    case "fade":
      return { style: { opacity: t } as CSSProperties, flash: 0 };
    case "slide":
      return {
        style: { transform: `translateX(${(1 - t) * width}px)` } as CSSProperties,
        flash: 0,
      };
    case "zoom":
      return {
        style: { opacity: t, transform: `scale(${1.25 - 0.25 * t})` } as CSSProperties,
        flash: 0,
      };
    case "flash":
      return { style: {}, flash: interpolate(frame, [0, 5], [0.3, 0], clamp) };
    default:
      return { style: {}, flash: 0 };
  }
}

function SceneView({
  scene,
  index,
  last,
  props,
}: {
  scene: EditPlanScene;
  index: number;
  last: boolean;
  props: EditVideoProps;
}) {
  const frame = useCurrentFrame();
  const { fps, width } = useVideoConfig();
  const asset = props.assets[scene.asset];
  const frames = editSceneFrames(scene);
  const zoom = interpolate(
    frame,
    [0, frames],
    motionZoom(scene.motion, asset?.kind ?? "video"),
    clamp,
  );
  const enter = entrance(sceneTransition(scene, index), frame, width);
  const end = last ? props.plan.end : null;
  const accent = props.accent ?? WARM;
  const framing =
    !asset || (scene.framing ?? "auto") === "auto"
      ? editFraming(props.format, asset?.width ?? 0, asset?.height ?? 0)
      : (scene.framing as EditFraming);
  // Under the next scene's transition the take keeps going while it has footage; then it holds.
  const speed = scene.speed ?? 1;
  const left =
    asset?.kind === "video" && asset.seconds !== null
      ? Math.floor(((asset.seconds - scene.from) * fps) / speed) - 1
      : Number.POSITIVE_INFINITY;
  const hold = Math.max(0, Math.min(left, frames + TRANSITION_FRAMES));
  const look = FILTER_PRESETS[scene.filter?.preset ?? "none"];
  return (
    <AbsoluteFill style={{ backgroundColor: "black", ...enter.style }}>
      <AbsoluteFill style={{ filter: filterCss(scene.filter) || undefined }}>
        {asset ? (
          <Freeze frame={hold} active={(f) => f > hold}>
            <Footage
              asset={asset}
              src={resolve(props.base, asset.src)}
              scene={scene}
              framing={framing}
              zoom={zoom}
              frames={frames}
            />
          </Freeze>
        ) : null}
      </AbsoluteFill>
      {look.tint ? (
        <AbsoluteFill style={{ background: look.tint, mixBlendMode: "soft-light" }} />
      ) : null}
      {look.vignette ? (
        <AbsoluteFill
          style={{
            background: "radial-gradient(ellipse at center, rgba(0,0,0,0) 55%, rgba(0,0,0,0.5))",
          }}
        />
      ) : null}
      <AbsoluteFill
        style={{
          background:
            "linear-gradient(180deg, rgba(0,0,0,0.35), rgba(0,0,0,0) 30%, rgba(0,0,0,0) 62%, rgba(0,0,0,0.4))",
        }}
      />
      {end
        ? null
        : sceneTextsFor(scene, props.format).map((text, i) => (
            <ScreenText
              key={text.id ?? `${i}-${text.text}`}
              text={text}
              accent={accent}
              end={frames}
            />
          ))}
      {end ? (
        <EndCard
          title={end.title}
          cta={end.cta}
          logo={props.logo ? resolve(props.base, props.logo) : null}
          accent={accent}
        />
      ) : null}
      {enter.flash > 0 ? (
        <AbsoluteFill style={{ background: "white", opacity: enter.flash }} />
      ) : null}
    </AbsoluteFill>
  );
}

function FontGate({ look }: { look: Look }) {
  useFontReady(look);
  return null;
}

export function EditVideo(props: EditVideoProps) {
  let at = 0;
  const count = props.plan.scenes.length;
  const tails = sceneTails(props.plan);
  const look = lookOf(props.font);
  const track = useMemo(() => editVoiceTrack(props.plan, props.voice), [props.plan, props.voice]);
  const groups = useMemo(() => captionGroups(track?.words ?? []), [track]);
  const captions = captionsOf(props.plan, props.format, props.voiceSource);
  // Over the end card the captions would cover its button: the card says it.
  const lastFrom = props.plan.end
    ? editVideoFrames(props.plan) - editSceneFrames(props.plan.scenes.at(-1) ?? { seconds: 0 })
    : null;
  const duck = props.plan.audio?.duck ?? true;
  // With a voice, the music goes down while it actually speaks; without one, in scenes with narration.
  const windows = !duck ? [] : track ? voiceWindows(track.words) : speechWindows(props.plan);
  const music = props.plan.music.volume;
  const total = editVideoFrames(props.plan);
  const voiceVolume = props.plan.audio?.voice ?? 1;
  return (
    <LookContext.Provider value={look}>
      <AbsoluteFill style={{ backgroundColor: "black" }}>
        {props.font ? <FontGate look={look} /> : null}
        {props.plan.scenes.map((scene, index) => {
          const from = at;
          const frames = editSceneFrames(scene);
          at += frames;
          return (
            <Sequence
              key={scene.id ?? index}
              from={from}
              durationInFrames={frames + (tails[index] ?? 0)}
              premountFor={EDIT_FPS}
            >
              <SceneView scene={scene} index={index} last={index === count - 1} props={props} />
            </Sequence>
          );
        })}
        {track?.clips.map((clip) => (
          <Sequence key={`${clip.at}-${clip.src}`} from={clip.at} durationInFrames={clip.frames}>
            <Audio src={resolve(props.base, clip.src)} volume={voiceVolume} />
          </Sequence>
        ))}
        {captions.show && groups.length > 0 && lastFrom !== 0 ? (
          <Sequence durationInFrames={lastFrom ?? undefined}>
            <Captions groups={groups} settings={captions} accent={props.accent ?? WARM} />
          </Sequence>
        ) : null}
        {props.music ? (
          <Audio
            src={resolve(props.base, props.music)}
            volume={(f) => music * duckFactor(windows, f) * musicFade(f, total)}
            loop
          />
        ) : null}
      </AbsoluteFill>
    </LookContext.Provider>
  );
}

export const editVideoSize = (format: EditFormat) => EDIT_SIZE[format];
