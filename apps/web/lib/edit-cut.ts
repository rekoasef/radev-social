import type { Edit, EditAsset, EditDocument } from "@radev/db";
import { fonts, parseTheme } from "@radev/slides";
import {
  type EditPlanContext,
  type EditPlanDoc,
  type EditVoiceTake,
  editCheckDocSchema,
  editPlanDocSchema,
  editVoiceDocSchema,
  normalizeEditPlan,
  proxyPath,
} from "@radev/video";
import type { EditVideoAsset, EditVideoProps } from "@radev/video/render/edit";
import { formatDateTime } from "./time";
import { STUDIO_TIME_ZONE } from "./video-time";

// What the editor gets (ADR 0037, E4): the plan with its ids, the player's props (with the editor's
// light copies), each take's length and frames (to trim and for thumbnails), the check's doubts
// following their scene by id, and the plan's versions. Scene cards are drawn from the plan on the
// client, because they change as the operator edits.

export type EditorAsset = {
  ref: string;
  kind: "video" | "photo";
  /** null in a photo. */
  seconds: number | null;
  width: number;
  height: number;
  /** The frames kept when preparing, as URLs (thumbnails and the timeline). */
  frames: { at: number; url: string }[];
};

export type EditDoubt = { seen: string; problem: string };

/** A saved version of the plan; `when` in the studio's time zone (rule 11). */
export type EditPlanVersion = { version: number; byHand: boolean; when: string };

export type EditCutView = {
  player: EditVideoProps;
  /** The current plan, with an id on every scene and text. */
  plan: EditPlanDoc;
  planVersion: number;
  /** The version of the plan the check looked at; null when no check could be read. */
  checkedVersion: number | null;
  /** The check's doubts by scene id. */
  doubts: Record<string, EditDoubt>;
  assets: Record<string, EditorAsset>;
  context: EditPlanContext;
  versions: EditPlanVersion[];
  /** The voice made (E6), or null: the editor says whether it still matches the narration. */
  voice: EditVoiceTake | null;
};

type Doc = Pick<EditDocument, "version" | "data">;

export type BuildEditCutInput = {
  edit: Pick<Edit, "id" | "format" | "brief" | "facts" | "voiceSource">;
  plan: Doc | null;
  check: Pick<EditDocument, "data"> | null;
  voice: Pick<EditDocument, "data"> | null;
  /** The version of the plan the check looked at (the current one, or an older one). */
  checkedPlan: Doc | null;
  assets: readonly EditAsset[];
  brand: EditBrandStyle;
  versions: readonly Pick<EditDocument, "version" | "origin" | "createdAt">[];
};

/** The path of a file inside the edit's folder (`prepared/f1.jpg`), for the player's `base`. */
const inside = (editId: string, path: string) => path.replace(`edits/${editId}/`, "");

export function buildEditCut(input: BuildEditCutInput): EditCutView | null {
  const { edit } = input;
  const parsed = editPlanDocSchema.safeParse(input.plan?.data);
  if (!parsed.success || !input.plan) return null;
  const plan = normalizeEditPlan(parsed.data, edit.format);

  const usable = input.assets.filter((a) => a.preparedFile && !a.problem);
  const shown: Record<string, EditVideoAsset> = {};
  const assets: Record<string, EditorAsset> = {};
  for (const asset of usable) {
    if (!asset.preparedFile || (asset.kind !== "video" && asset.kind !== "photo")) continue;
    shown[asset.ref] = {
      kind: asset.kind,
      src: asset.kind === "video" ? proxyPath(asset.ref) : inside(edit.id, asset.preparedFile),
      width: asset.width ?? 0,
      height: asset.height ?? 0,
      seconds: asset.kind === "video" ? asset.seconds : null,
    };
    assets[asset.ref] = {
      ref: asset.ref,
      kind: asset.kind,
      seconds: asset.kind === "video" ? asset.seconds : null,
      width: asset.width ?? 0,
      height: asset.height ?? 0,
      frames: (asset.frames ?? []).map((f) => ({ at: f.at, url: `/media/${f.file}` })),
    };
  }
  const music = plan.music.asset ? usable.find((a) => a.ref === plan.music.asset) : undefined;
  const logo = usable.find((a) => a.kind === "logo");
  const voiceDoc = editVoiceDocSchema.safeParse(input.voice?.data);
  const voice: EditVoiceTake | null = voiceDoc.success
    ? { source: voiceDoc.data.source, parts: voiceDoc.data.parts }
    : null;
  // The client's recording plays before Whisper listens to it (only without captions).
  const recording = usable.find((a) => a.kind === "voice");
  const heard: EditVoiceTake | null =
    edit.voiceSource === "uploaded" && recording?.preparedFile && recording.seconds
      ? {
          source: "uploaded",
          parts: [
            {
              text: "",
              audio: inside(edit.id, recording.preparedFile),
              seconds: recording.seconds,
              words: [],
            },
          ],
        }
      : null;

  const { checkedVersion, doubts } = readDoubts(input, edit.format);

  return {
    player: {
      format: edit.format,
      plan: { scenes: plan.scenes, end: plan.end, music: plan.music, audio: plan.audio },
      assets: shown,
      music:
        music?.kind === "music" && music.preparedFile ? inside(edit.id, music.preparedFile) : null,
      logo: logo?.preparedFile
        ? inside(edit.id, logo.preparedFile)
        : input.brand.logo
          ? `/media/${input.brand.logo}`
          : null,
      accent: input.brand.accent,
      font: input.brand.font,
      voiceSource: edit.voiceSource,
      voice: edit.voiceSource === "none" ? null : (voice ?? heard),
      base: `/media/edits/${edit.id}/`,
    },
    plan,
    planVersion: input.plan.version,
    checkedVersion,
    doubts,
    assets,
    context: editPlanContext(edit, input.assets),
    versions: input.versions.map((v) => ({
      version: v.version,
      byHand: v.origin === "operator",
      when: formatDateTime(v.createdAt, STUDIO_TIME_ZONE),
    })),
    voice: edit.voiceSource === "none" ? null : voice,
  };
}

/** The check's doubts by the id of their scene, read from the version of the plan it looked at. */
function readDoubts(
  input: BuildEditCutInput,
  format: Edit["format"],
): { checkedVersion: number | null; doubts: Record<string, EditDoubt> } {
  const check = editCheckDocSchema.safeParse(input.check?.data);
  const checked = editPlanDocSchema.safeParse(input.checkedPlan?.data);
  if (!check.success || !checked.success || input.checkedPlan?.version !== check.data.planVersion) {
    return { checkedVersion: null, doubts: {} };
  }
  const scenes = normalizeEditPlan(checked.data, format).scenes;
  const doubts: Record<string, EditDoubt> = {};
  for (const verdict of check.data.scenes) {
    const id = scenes[verdict.scene - 1]?.id;
    if (!verdict.ok && id) doubts[id] = { seen: verdict.seen, problem: verdict.problem };
  }
  return { checkedVersion: check.data.planVersion, doubts };
}

/** What `checkEditPlan` needs to know about the edit (the same the worker gives it). */
export function editPlanContext(
  edit: Pick<Edit, "brief" | "facts" | "voiceSource">,
  assets: readonly EditAsset[],
): EditPlanContext {
  return {
    assets: assets
      .filter((a) => a.preparedAt && !a.problem)
      .map(({ ref, kind, seconds }) => ({ ref, kind, seconds })),
    brief: edit.brief,
    facts: edit.facts,
    voice: edit.voiceSource,
  };
}

export type EditBrandStyle = Pick<EditVideoProps, "accent" | "font"> & {
  /** The brand's logo (a path in MEDIA_DIR), used when the edit has no logo of its own. */
  logo: string | null;
};

/**
 * What the edit takes from its brand's theme (rule 6): the accent for labels and the end card's
 * button, and the titles' typeface. Without a brand (or with an unreadable theme), the neutral
 * style: yellow and Hanken Grotesk.
 */
export function brandStyle(
  brand: {
    stylePreset: string;
    themeTokens: Record<string, unknown>;
    assets?: readonly { id: string; role: string; path: string }[];
  } | null,
): EditBrandStyle {
  const none = { accent: null, font: null, logo: null };
  if (!brand) return none;
  const parsed = parseTheme(brand.stylePreset, brand.themeTokens);
  const logos = (brand.assets ?? []).filter((a) => a.role === "logo");
  const logo =
    (parsed.ok ? logos.find((a) => a.id === parsed.theme.tokens.logoAsset) : null) ?? logos[0];
  if (!parsed.ok) return { ...none, logo: logo?.path ?? null };
  const { colors, fonts: chosen } = parsed.theme.tokens;
  return {
    accent: colors.accent,
    font: { family: fonts[chosen.display.family].cssFamily, weight: chosen.display.weight },
    logo: logo?.path ?? null,
  };
}
