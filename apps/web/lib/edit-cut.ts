import type { Edit, EditAsset, EditDocument } from "@radev/db";
import { parseTheme } from "@radev/slides";
import {
  type EditCheckDoc,
  type EditPlanDoc,
  editCheckDocSchema,
  editPlanDocSchema,
  nearestFrame,
  proxyPath,
} from "@radev/video";
import type { EditVideoAsset, EditVideoProps } from "@radev/video/render/edit";

// What the editor page shows of the AI's cut (ADR 0037): the player's props (with the editor's
// light copies) and one card per scene with its thumbnail, its span and the check's doubt.

export type EditSceneView = {
  n: number;
  /** The scene's first frame in the video (the player jumps there). */
  startFrame: number;
  asset: string;
  kind: "video" | "photo" | null;
  span: string;
  thumbnail: string | null;
  say: string;
  title: string;
  chips: string[];
  why: string;
  keepSound: boolean;
  /** What the check saw and why it doubts; null when it found nothing (or did not run). */
  doubt: { seen: string; problem: string } | null;
};

export type EditCutView = {
  player: EditVideoProps;
  plan: EditPlanDoc;
  planVersion: number;
  /** null: the check did not run on this version of the plan. */
  checked: boolean;
  scenes: EditSceneView[];
  seconds: number;
};

const FPS = 30;
const seconds = (n: number) => `${(Math.round(n * 10) / 10).toFixed(1).replace(".", ",")} s`;

/** The path of a file inside the edit's folder (`prepared/f1.jpg`), for the player's `base`. */
const inside = (editId: string, path: string) => path.replace(`edits/${editId}/`, "");

/** The brand's accent color, for the editor's labels and the end card's button (null: no brand). */
export function brandAccent(
  brand: { stylePreset: string; themeTokens: Record<string, unknown> } | null,
): string | null {
  if (!brand) return null;
  const parsed = parseTheme(brand.stylePreset, brand.themeTokens);
  return parsed.ok ? parsed.theme.tokens.colors.accent : null;
}

export function buildEditCut(
  edit: Pick<Edit, "id" | "format">,
  planDoc: Pick<EditDocument, "version" | "data"> | null,
  checkDoc: Pick<EditDocument, "data"> | null,
  assets: readonly EditAsset[],
  accent: string | null = null,
): EditCutView | null {
  const parsed = editPlanDocSchema.safeParse(planDoc?.data);
  if (!parsed.success || !planDoc) return null;
  const plan = parsed.data;
  const check = editCheckDocSchema.safeParse(checkDoc?.data);
  const current: EditCheckDoc | null =
    check.success && check.data.planVersion === planDoc.version ? check.data : null;

  const byRef = new Map(assets.filter((a) => a.preparedFile && !a.problem).map((a) => [a.ref, a]));
  const shown: Record<string, EditVideoAsset> = {};
  for (const scene of plan.scenes) {
    const asset = byRef.get(scene.asset);
    if (!asset?.preparedFile || (asset.kind !== "video" && asset.kind !== "photo")) continue;
    shown[asset.ref] = {
      kind: asset.kind,
      src: asset.kind === "video" ? proxyPath(asset.ref) : inside(edit.id, asset.preparedFile),
      width: asset.width ?? 0,
      height: asset.height ?? 0,
    };
  }
  const music = plan.music.asset ? byRef.get(plan.music.asset) : undefined;
  const logo = assets.find((a) => a.kind === "logo" && a.preparedFile && !a.problem);

  let frame = 0;
  const scenes = plan.scenes.map((scene, i): EditSceneView => {
    const asset = byRef.get(scene.asset);
    const kind = asset?.kind === "video" || asset?.kind === "photo" ? asset.kind : null;
    const thumb = nearestFrame(asset?.frames ?? [], scene.from + Math.min(0.5, scene.seconds / 2));
    const verdict = current?.scenes.find((s) => s.scene === i + 1);
    const view: EditSceneView = {
      n: i + 1,
      startFrame: frame,
      asset: scene.asset,
      kind,
      span:
        kind === "video"
          ? `del ${seconds(scene.from)} al ${seconds(scene.from + scene.seconds)}`
          : seconds(scene.seconds),
      thumbnail: thumb ? `/media/${thumb.file}` : null,
      say: scene.say,
      title: scene.title,
      chips: scene.chips,
      why: scene.why,
      keepSound: scene.keepSound,
      doubt: verdict && !verdict.ok ? { seen: verdict.seen, problem: verdict.problem } : null,
    };
    frame += Math.max(1, Math.round(scene.seconds * FPS));
    return view;
  });

  return {
    player: {
      format: edit.format,
      plan: { scenes: plan.scenes, end: plan.end, music: plan.music },
      assets: shown,
      music:
        music?.kind === "music" && music.preparedFile ? inside(edit.id, music.preparedFile) : null,
      logo: logo?.preparedFile ? inside(edit.id, logo.preparedFile) : null,
      accent,
      base: `/media/edits/${edit.id}/`,
    },
    plan,
    planVersion: planDoc.version,
    checked: current !== null,
    scenes,
    seconds: plan.scenes.reduce((sum, s) => sum + s.seconds, 0),
  };
}
