import type { Edit, EditAsset, EditDocument } from "@radev/db";
import {
  type CameraCatalog,
  type CameraPlanDoc,
  type CameraVideoProps,
  cameraCatalogSchema,
  cameraPlanDocSchema,
  cameraVideoProps,
  checkCameraPlan,
  clock,
  cutCovers,
  cutPieces,
  cutSeconds,
  EDIT_FPS,
  type EditFont,
  type EditTranscriptDoc,
  editTranscriptDocSchema,
  keptWord,
  markedFace,
  partIndexAt,
  recordedSeconds,
  recordingParts,
  sameRecordings,
  spelledWord,
  strongWords,
  wordFrame,
} from "@radev/video";
import type { EditPlanVersion } from "./edit-cut";
import { formatDateTime } from "./time";
import { STUDIO_TIME_ZONE } from "./video-time";

// An on-camera cut in the panel (ADR 0037, C2 and C3). The server reads the documents once
// (`buildCameraCut`); what is shown comes out of a cut (`cameraCutView`), so the editor works it out
// again in the browser with every change by hand.

/** What the player needs of a file (no dates: it travels to the browser). */
export type CameraCutAsset = {
  id: string;
  ref: string;
  kind: EditAsset["kind"];
  preparedFile: string | null;
  width: number | null;
  height: number | null;
  seconds: number | null;
  ready: boolean;
  /** Why it could not be used. */
  problem?: string | null;
  /** The frames kept when preparing, as URLs (the takes' thumbnails). */
  frames: { at: number; url: string }[];
  /** The face all along a recording, for the camera (ADR 0053); none: it was not found. */
  faces?: EditAsset["faces"];
};

export type CameraCutSource = {
  edit: Pick<Edit, "id" | "format">;
  plan: CameraPlanDoc;
  planVersion: number;
  versions: EditPlanVersion[];
  transcript: EditTranscriptDoc;
  /** Empty if the edit has no filler takes. */
  catalog: CameraCatalog;
  assets: CameraCutAsset[];
  /** `logo`: the brand's logo file in `media/` (`brandVideoStyle`), for the end card. */
  brand: { accent: string | null; font: EditFont; logo: string | null };
};

export type BuildCameraCutInput = {
  edit: Pick<Edit, "id" | "format">;
  /** The current `plan` document, with its version. */
  plan: Pick<EditDocument, "data" | "version"> | null;
  transcript: unknown;
  catalog: unknown;
  assets: readonly EditAsset[];
  brand: { accent: string | null; font: EditFont; logo: string | null };
  versions: readonly Pick<EditDocument, "version" | "origin" | "createdAt">[];
};

/** Null if a document cannot be read, the cut is of another recording or the recording is gone. */
export function buildCameraCut(input: BuildCameraCutInput): CameraCutSource | null {
  const plan = cameraPlanDocSchema.safeParse(input.plan?.data);
  const transcript = editTranscriptDocSchema.safeParse(input.transcript);
  if (!input.plan || !plan.success || !transcript.success) return null;
  if (!sameRecordings(plan.data, transcript.data)) return null;
  const catalog = cameraCatalogSchema.safeParse(input.catalog);
  const source: CameraCutSource = {
    edit: { id: input.edit.id, format: input.edit.format },
    plan: plan.data,
    planVersion: input.plan.version,
    versions: input.versions.map((v) => ({
      version: v.version,
      byHand: v.origin === "operator",
      when: formatDateTime(v.createdAt, STUDIO_TIME_ZONE),
    })),
    transcript: transcript.data,
    catalog: catalog.success ? catalog.data : { clips: [], moments: [] },
    assets: input.assets.map((a) => ({
      id: a.id,
      ref: a.ref,
      kind: a.kind,
      preparedFile: a.preparedFile,
      width: a.width,
      height: a.height,
      seconds: a.seconds,
      ready: a.preparedAt !== null && !a.problem,
      problem: a.problem,
      frames: (a.frames ?? []).map((f) => ({ at: f.at, url: `/media/${f.file}` })),
      ...(a.faces ? { faces: a.faces } : {}),
    })),
    brand: input.brand,
  };
  return cameraCutView(source, plan.data) ? source : null;
}

export type CameraLine = {
  /** The frame of the video where it starts. */
  frame: number;
  at: string;
  text: string;
  why: string;
  covers: { ref: string; words: string; shows: string; related: boolean }[];
};

/** A word of the recording as the transcript panel shows it. */
export type CameraWord = {
  id: number;
  /** As the captions write it. */
  text: string;
  heard: string;
  kept: boolean;
  strong: boolean;
  /** The frame of the video where it is said; null if it went out. */
  frame: number | null;
};

export type CameraPhrase = {
  /** The second of its recording where it starts. */
  at: string;
  /** Which recording it is from: its place in `recordings`. */
  recording: number;
  first: number;
  last: number;
  words: CameraWord[];
};

/** A filler take over some words, as the transcript shows it. */
export type CameraCoverView = {
  index: number;
  first: number;
  last: number;
  ref: string;
  shows: string;
  related: boolean;
  /** In split screen (C8). */
  split: boolean;
  /** It has the circle: it goes over all the frame. */
  marked: boolean;
};

/** A moment of the catalog that can be put over some words, with a frame of it. */
export type CameraMoment = { id: string; ref: string; shows: string; thumb: string | null };

export type CameraCutView = {
  player: CameraVideoProps;
  seconds: number;
  recordingSeconds: number;
  idea: string;
  request: string | null;
  lines: CameraLine[];
  phrases: CameraPhrase[];
  removed: string[];
  doubts: string[];
  /** What the code finds (a video too short, a take hardly seen); it does not stop saving. */
  problems: string[];
  covers: CameraCoverView[];
  moments: CameraMoment[];
  /**
   * The recordings, in the order of `player.people`, with their size: to turn a point marked on the
   * player into the face (C4a). `faceMarked`: the operator already did;
   * `faceFollowed`: it was found, and the camera follows it.
   */
  recordings: {
    id: string;
    ref: string;
    width: number;
    height: number;
    faceMarked: boolean;
    faceFollowed: boolean;
  }[];
};

/** What a cut looks like, or null if its recording is gone. */
export function cameraCutView(source: CameraCutSource, plan: CameraPlanDoc): CameraCutView | null {
  const { transcript, edit } = source;
  const player = cameraVideoProps({
    edit,
    plan,
    transcript,
    assets: source.assets.map((a) => ({
      ...a,
      preparedAt: a.ready ? new Date(0) : null,
      problem: null,
    })),
    brand: source.brand,
    brandLogo: source.brand.logo ? `/media/${source.brand.logo}` : null,
    copies: "editor",
    base: `/media/edits/${edit.id}/`,
  });
  if (!player) return null;

  const words = transcript.phrases.flatMap((p) => p.words);
  const text = (first: number, last: number) =>
    words
      .filter((w) => w.id >= first && w.id <= last)
      .map((w) => spelledWord(plan, transcript, w.id))
      .join(" ");
  const placed = cutPieces(transcript, plan.pieces);
  const clips = source.assets.map((a) => ({
    ref: a.ref,
    seconds: a.kind === "video" ? a.seconds : null,
  }));
  const shown = new Set(
    cutCovers(plan, transcript, placed, clips)
      .filter((c) => c.frames > 0)
      .map((c) => c.index),
  );
  const strong = strongWords(plan, transcript);
  const parts = recordingParts(transcript);

  return {
    player,
    seconds: cutSeconds(placed),
    recordingSeconds: recordedSeconds(transcript),
    idea: plan.idea,
    request: plan.request,
    lines: placed.map((piece) => ({
      frame: piece.from,
      at: clock(piece.from / EDIT_FPS),
      text: text(piece.first, piece.last),
      why: plan.pieces.find((p) => p.first === piece.first)?.why ?? "",
      covers: plan.covers
        .filter((c, i) => shown.has(i) && c.first >= piece.first && c.first <= piece.last)
        .map((c) => ({
          ref: c.asset,
          words: text(c.first, c.last),
          shows: c.shows,
          related: c.link === "related",
        })),
    })),
    phrases: transcript.phrases
      .filter((p) => p.words.length > 0)
      .map((phrase) => ({
        at: clock(phrase.start - (parts[partIndexAt(parts, phrase.start)]?.from ?? 0)),
        recording: partIndexAt(parts, phrase.start),
        first: phrase.words[0]?.id ?? 0,
        last: phrase.words.at(-1)?.id ?? 0,
        words: phrase.words.map((w) => ({
          id: w.id,
          text: spelledWord(plan, transcript, w.id),
          heard: w.word,
          kept: keptWord(plan, w.id),
          strong: strong.has(w.id),
          frame: wordFrame(transcript, placed, w.id, "start"),
        })),
      })),
    removed: plan.removed,
    doubts: plan.doubts,
    problems: checkCameraPlan(plan, transcript, source.catalog).map((p) => p.message),
    covers: plan.covers.map((c, index) => ({
      index,
      first: c.first,
      last: c.last,
      ref: c.asset,
      shows: c.shows,
      related: c.link === "related",
      split: c.split ?? false,
      marked: plan.mark ? plan.mark.at >= c.first && plan.mark.at <= c.last : false,
    })),
    moments: source.catalog.moments.map((m) => ({
      id: m.id,
      ref: m.clip,
      shows: m.shows,
      thumb: nearestFrame(
        source.assets.find((a) => a.ref === m.clip)?.frames ?? [],
        (m.from + m.to) / 2,
      ),
    })),
    recordings: parts.map((part) => {
      const asset = source.assets.find((a) => a.id === part.assetId);
      return {
        id: part.assetId,
        ref: part.ref,
        width: asset?.width ?? 0,
        height: asset?.height ?? 0,
        faceMarked: markedFace(plan, part.assetId) !== undefined,
        faceFollowed: Boolean(player.people.find((p) => p.asset === part.assetId)?.track),
      };
    }),
  };
}

/** The kept frame closest to a second, or null. */
function nearestFrame(
  frames: readonly { at: number; url: string }[],
  second: number,
): string | null {
  let best: { at: number; url: string } | null = null;
  for (const frame of frames) {
    if (!best || Math.abs(frame.at - second) < Math.abs(best.at - second)) best = frame;
  }
  return best?.url ?? null;
}
