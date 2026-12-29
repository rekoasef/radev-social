import type { EditAssetKind, EditFormat, EditVoiceSource } from "@radev/core";
import type { FaceSample } from "../camera/face-track";
import { type ColorSettings, isNaturalColor } from "../color";
import type { EditVideoAsset, EditVideoProps } from "../render/EditVideo";
import type { EditPlan } from "./plan";
import { proxyPath } from "./prepare";
import { type EditVoiceTake, editVoiceDocSchema } from "./voice";

// Lo que recibe la composición `edit` (ADR 0037): lo arma igual el reproductor del panel y el render
// del worker, así lo que se ve en el editor es lo que sale. Cambian las copias (la liviana del
// editor o la de 1920 px) y cómo se nombran los archivos (URL en el panel, ruta dentro de la
// carpeta de la edición en el render, que la sirve como `public`).

/** La música propia hecha por código, dentro de la carpeta de la edición (sin música subida). */
export const EDIT_MUSIC_BED = "music/bed.wav";

/** Lo que la composición necesita de cada archivo subido. */
export type EditPropsAsset = {
  ref: string;
  kind: EditAssetKind;
  /** Relativo a MEDIA_DIR (`edits/<id>/prepared/v1.mp4`). */
  preparedFile: string | null;
  width: number | null;
  height: number | null;
  seconds: number | null;
  /** Dónde está la cara a lo largo de una grabación a cámara (ADR 0053, D2). */
  faces?: readonly FaceSample[] | null;
  preparedAt: Date | null;
  problem: string | null;
};

export type EditVideoPropsInput = {
  edit: { id: string; format: EditFormat; voiceSource: EditVoiceSource };
  plan: Pick<EditPlan, "scenes" | "end" | "music" | "audio" | "captions"> & {
    color?: ColorSettings | null;
  };
  assets: readonly EditPropsAsset[];
  /** El documento `voice` (sin validar), o null. */
  voice: unknown;
  brand: Pick<EditVideoProps, "accent" | "font">;
  /** `editor`: las copias livianas; `render`: las de 1920 px. */
  copies: "editor" | "render";
  /** El logo de la marca si la edición no subió uno: URL en el panel, ruta en la carpeta en el render. */
  brandLogo: string | null;
  /** La música hecha por código (`EDIT_MUSIC_BED`) si existe y no se subió música; null: ninguna. */
  bed: string | null;
  /** `/media/edits/<id>/` en el panel; vacío en el render. */
  base: string;
};

/** El documento de la voz, para la composición y el editor (null si no hay o no se lee). */
export function editVoiceTake(data: unknown): EditVoiceTake | null {
  const doc = editVoiceDocSchema.safeParse(data);
  return doc.success ? { source: doc.data.source, parts: doc.data.parts } : null;
}

export function editVideoProps(input: EditVideoPropsInput): EditVideoProps {
  const { edit, plan } = input;
  /** A file of the edit, inside its folder (`prepared/f1.jpg`). */
  const inside = (path: string) => path.replace(`edits/${edit.id}/`, "");
  const usable = input.assets.filter((a) => a.preparedFile && a.preparedAt && !a.problem);

  const assets: Record<string, EditVideoAsset> = {};
  for (const asset of usable) {
    if (!asset.preparedFile || (asset.kind !== "video" && asset.kind !== "photo")) continue;
    assets[asset.ref] = {
      kind: asset.kind,
      src:
        asset.kind === "video" && input.copies === "editor"
          ? proxyPath(asset.ref)
          : inside(asset.preparedFile),
      width: asset.width ?? 0,
      height: asset.height ?? 0,
      seconds: asset.kind === "video" ? asset.seconds : null,
    };
  }
  const music = plan.music.asset ? usable.find((a) => a.ref === plan.music.asset) : undefined;
  const logo = usable.find((a) => a.kind === "logo");

  // The client's recording plays before Whisper listens to it (only without captions).
  const recording = usable.find((a) => a.kind === "voice");
  const heard: EditVoiceTake | null =
    edit.voiceSource === "uploaded" && recording?.preparedFile && recording.seconds
      ? {
          source: "uploaded",
          parts: [
            {
              text: "",
              audio: inside(recording.preparedFile),
              seconds: recording.seconds,
              words: [],
            },
          ],
        }
      : null;

  return {
    format: edit.format,
    plan: {
      scenes: plan.scenes,
      end: plan.end,
      music: plan.music,
      audio: plan.audio,
      captions: plan.captions,
      color: plan.color && !isNaturalColor(plan.color) ? plan.color : null,
    },
    assets,
    music:
      music?.kind === "music" && music.preparedFile
        ? inside(music.preparedFile)
        : plan.music.asset === null
          ? input.bed
          : null,
    logo: logo?.preparedFile ? inside(logo.preparedFile) : input.brandLogo,
    accent: input.brand.accent,
    font: input.brand.font,
    voiceSource: edit.voiceSource,
    voice: edit.voiceSource === "none" ? null : (editVoiceTake(input.voice) ?? heard),
    base: input.base,
  };
}
