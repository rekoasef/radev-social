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
import { EDIT_FPS, EDIT_SIZE, type EditFraming, editFraming } from "../edits/framing";
import type { EditPlan, EditPlanScene } from "../edits/plan";

// Un video armado con el material del operador (ADR 0037). La misma composición la dibuja el
// reproductor del panel (en el navegador, con las copias livianas) y la renderiza el worker (con las
// de 1920 px): lo que se ve en el editor es lo que sale. Parte del aviso de la casa
// (`spikes/video-edit`). Todavía sin voz ni subtítulos (E6) y con un estilo fijo (la marca, E4/E5).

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
  /** Vacío en el render (`staticFile`); en el panel, la URL de la carpeta de la edición con `/`. */
  base: string;
};

const FONT = "'Hanken Grotesk Variable', sans-serif";
const WARM = "#ffc857";
const SHADOW = "0 4px 32px rgba(0,0,0,0.8), 0 2px 8px rgba(0,0,0,0.75)";
const clamp = { extrapolateLeft: "clamp", extrapolateRight: "clamp" } as const;

/** Los cuadros de una escena (al menos uno). */
export const sceneFrames = (scene: Pick<EditPlanScene, "seconds">) =>
  Math.max(1, Math.round(scene.seconds * EDIT_FPS));

/** Los cuadros del video entero. */
export const editVideoFrames = (plan: Pick<EditPlan, "scenes">) =>
  plan.scenes.reduce((sum, scene) => sum + sceneFrames(scene), 0);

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

function Title({ text }: { text: string }) {
  const p = useIn(0.05);
  const unit = useUnit();
  const { height } = useVideoConfig();
  const size = (text.length <= 14 ? 132 : text.length <= 28 ? 104 : 84) * unit;
  return (
    <div
      style={{
        position: "absolute",
        top: height * 0.15,
        left: 60 * unit,
        right: 60 * unit,
        textAlign: "center",
        fontFamily: FONT,
        fontWeight: 900,
        fontSize: size,
        lineHeight: 1.12,
        color: "white",
        textShadow: SHADOW,
        textWrap: "balance",
        ...rise(p, unit),
      }}
    >
      {text}
    </div>
  );
}

function Chip({ label, at }: { label: string; at: number }) {
  const p = useIn(at);
  const unit = useUnit();
  return (
    <div
      style={{
        ...rise(p, unit),
        fontFamily: FONT,
        fontWeight: 800,
        fontSize: 62 * unit,
        color: "#1c1a16",
        background: "rgba(255,255,255,0.94)",
        borderRadius: 999,
        padding: `${16 * unit}px ${48 * unit}px`,
        boxShadow: "0 12px 34px rgba(0,0,0,0.28)",
      }}
    >
      {label}
    </div>
  );
}

function EndCard({ title, cta, logo }: { title: string; cta: string; logo: string | null }) {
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
            color: "#1c1a16",
            background: WARM,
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

/** La toma o la foto: llena el cuadro, o entera sobre una copia desenfocada (`editFraming`). */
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
  const cover: CSSProperties = { width: "100%", height: "100%", objectFit: "cover" };
  const media = (style: CSSProperties, sound: boolean) =>
    asset.kind === "photo" ? (
      <Img src={src} style={style} />
    ) : (
      <OffthreadVideo
        src={src}
        trimBefore={Math.round(scene.from * fps)}
        muted={!sound}
        volume={sound ? 0.7 : 0}
        style={style}
      />
    );
  if (framing === "cover") {
    return media({ ...cover, transform: `scale(${zoom})` }, scene.keepSound);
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
  const unit = useUnit();
  const { height } = useVideoConfig();
  const asset = props.assets[scene.asset];
  const frames = sceneFrames(scene);
  // Photos move a little more: they have no motion of their own.
  const zoom = interpolate(frame, [0, frames], [1, asset?.kind === "photo" ? 1.08 : 1.04], clamp);
  const flash = index === 0 ? 0 : interpolate(frame, [0, 5], [0.3, 0], clamp);
  const end = last ? props.plan.end : null;
  return (
    <AbsoluteFill style={{ backgroundColor: "black" }}>
      {asset ? (
        <Footage
          asset={asset}
          src={resolve(props.base, asset.src)}
          scene={scene}
          framing={editFraming(props.format, asset.width, asset.height)}
          zoom={zoom}
        />
      ) : null}
      <AbsoluteFill
        style={{
          background:
            "linear-gradient(180deg, rgba(0,0,0,0.35), rgba(0,0,0,0) 30%, rgba(0,0,0,0) 62%, rgba(0,0,0,0.4))",
        }}
      />
      {scene.title && !end ? <Title text={scene.title} /> : null}
      {scene.chips.length > 0 && !end ? (
        <div
          style={{
            position: "absolute",
            top: height * (scene.title ? 0.36 : 0.15),
            left: 0,
            right: 0,
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            gap: 24 * unit,
          }}
        >
          {scene.chips.map((label, i) => (
            <Chip key={label} label={label} at={0.2 + i * 0.4} />
          ))}
        </div>
      ) : null}
      {end ? (
        <EndCard
          title={end.title}
          cta={end.cta}
          logo={props.logo ? resolve(props.base, props.logo) : null}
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
        const frames = sceneFrames(scene);
        at += frames;
        return (
          <Sequence
            // biome-ignore lint/suspicious/noArrayIndexKey: the scenes have no id; their order is their identity
            key={index}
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
