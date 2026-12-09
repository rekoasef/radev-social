import "@fontsource-variable/hanken-grotesk";
import type { EditFormat } from "@radev/core";
import type { CSSProperties } from "react";
import {
  AbsoluteFill,
  Audio,
  Img,
  interpolate,
  OffthreadVideo,
  Sequence,
  spring,
  staticFile,
  useCurrentFrame,
  useVideoConfig,
} from "remotion";
import { CENTER, editSceneFrames, motionZoom, sceneTextsFor } from "../edits/editor";
import { EDIT_FPS, EDIT_SIZE, type EditFraming, editFraming } from "../edits/framing";
import type { EditPlan, EditPlanScene, EditText } from "../edits/plan";

// Un video armado con el material del operador (ADR 0037). La misma composición la dibuja el
// reproductor del panel (en el navegador, con las copias livianas) y la renderiza el worker (con las
// de 1920 px): lo que se ve en el editor es lo que sale. Parte del aviso de la casa
// (`spikes/video-edit`). Todavía sin voz ni subtítulos (E6); de la marca, por ahora, solo el color.

export type EditVideoAsset = {
  kind: "video" | "photo";
  /** Ruta relativa a `base` (o a la carpeta pública en el render). */
  src: string;
  width: number;
  height: number;
};

export type EditVideoProps = {
  format: EditFormat;
  plan: Pick<EditPlan, "scenes" | "end" | "music">;
  /** Las tomas y fotos del plan, por su nombre corto (`v1`, `f2`). */
  assets: Record<string, EditVideoAsset>;
  /** La música subida (ruta como `src`), o null. */
  music: string | null;
  logo: string | null;
  /** El color de acento de la marca (`#rrggbb`) para carteles y el botón final; null: amarillo. */
  accent: string | null;
  /** Vacío en el render (`staticFile`); en el panel, la URL de la carpeta de la edición con `/`. */
  base: string;
};

const FONT = "'Hanken Grotesk Variable', sans-serif";
const WARM = "#ffc857";
const SHADOW = "0 4px 32px rgba(0,0,0,0.8), 0 2px 8px rgba(0,0,0,0.75)";
const clamp = { extrapolateLeft: "clamp", extrapolateRight: "clamp" } as const;

/** Los cuadros del video entero. */
export const editVideoFrames = (plan: Pick<EditPlan, "scenes">) =>
  plan.scenes.reduce((sum, scene) => sum + editSceneFrames(scene), 0);

const resolve = (base: string, path: string) => (base ? `${base}${path}` : staticFile(path));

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
    fontFamily: FONT,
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
          fontWeight: 900,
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
          fontWeight: 800,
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
        fontWeight: 800,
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
          fontFamily: FONT,
          fontWeight: 900,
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
            fontFamily: FONT,
            fontWeight: 900,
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
}: {
  asset: EditVideoAsset;
  src: string;
  scene: EditPlanScene;
  framing: EditFraming;
  zoom: number;
}) {
  const { fps } = useVideoConfig();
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
        volume={sound ? 0.7 : 0}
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
  const asset = props.assets[scene.asset];
  const frames = editSceneFrames(scene);
  const zoom = interpolate(
    frame,
    [0, frames],
    motionZoom(scene.motion, asset?.kind ?? "video"),
    clamp,
  );
  const flash = index === 0 ? 0 : interpolate(frame, [0, 5], [0.3, 0], clamp);
  const end = last ? props.plan.end : null;
  const accent = props.accent ?? WARM;
  const framing =
    !asset || (scene.framing ?? "auto") === "auto"
      ? editFraming(props.format, asset?.width ?? 0, asset?.height ?? 0)
      : (scene.framing as EditFraming);
  return (
    <AbsoluteFill style={{ backgroundColor: "black" }}>
      {asset ? (
        <Footage
          asset={asset}
          src={resolve(props.base, asset.src)}
          scene={scene}
          framing={framing}
          zoom={zoom}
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
      <AbsoluteFill style={{ background: "white", opacity: flash }} />
    </AbsoluteFill>
  );
}

export function EditVideo(props: EditVideoProps) {
  let at = 0;
  const count = props.plan.scenes.length;
  return (
    <AbsoluteFill style={{ backgroundColor: "black" }}>
      {props.plan.scenes.map((scene, index) => {
        const from = at;
        const frames = editSceneFrames(scene);
        at += frames;
        return (
          <Sequence
            key={scene.id ?? index}
            from={from}
            durationInFrames={frames}
            premountFor={EDIT_FPS}
          >
            <SceneView scene={scene} index={index} last={index === count - 1} props={props} />
          </Sequence>
        );
      })}
      {props.music ? (
        <Audio src={resolve(props.base, props.music)} volume={props.plan.music.volume} loop />
      ) : null}
    </AbsoluteFill>
  );
}

export const editVideoSize = (format: EditFormat) => EDIT_SIZE[format];
