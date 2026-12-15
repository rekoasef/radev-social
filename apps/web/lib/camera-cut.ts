import type { Edit, EditAsset } from "@radev/db";
import {
  type CameraVideoProps,
  cameraPlanDocSchema,
  cameraVideoProps,
  clock,
  cutCovers,
  cutPieces,
  cutSeconds,
  EDIT_FPS,
  editTranscriptDocSchema,
} from "@radev/video";

// What the panel shows of an on-camera cut (ADR 0037, C2): the player's props, what stayed with the
// take over it, and the whole recording with what went out. Read only: changing it by hand is C3.

export type CameraLine = {
  /** The frame of the video where it starts. */
  frame: number;
  at: string;
  text: string;
  why: string;
  covers: { ref: string; words: string; shows: string; related: boolean }[];
};

/** A phrase of the recording, split into what stayed and what went out. */
export type CameraPhrase = { at: string; runs: { text: string; kept: boolean }[] };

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
};

export type BuildCameraCutInput = {
  edit: Pick<Edit, "id" | "format">;
  /** The `plan` and `transcript` documents, as saved. */
  plan: unknown;
  transcript: unknown;
  assets: readonly EditAsset[];
};

/** Null if a document cannot be read or the cut is of another recording. */
export function buildCameraCut(input: BuildCameraCutInput): CameraCutView | null {
  const plan = cameraPlanDocSchema.safeParse(input.plan);
  const transcript = editTranscriptDocSchema.safeParse(input.transcript);
  if (!plan.success || !transcript.success) return null;
  if (plan.data.assetId !== transcript.data.assetId) return null;
  const { pieces, covers } = plan.data;
  const player = cameraVideoProps({
    edit: input.edit,
    plan: plan.data,
    transcript: transcript.data,
    assets: input.assets,
    copies: "editor",
    base: `/media/edits/${input.edit.id}/`,
  });
  if (!player) return null;

  const spelled = new Map(plan.data.spelling.map((s) => [s.id, s.word]));
  const words = transcript.data.phrases.flatMap((p) => p.words);
  const text = (first: number, last: number) =>
    words
      .filter((w) => w.id >= first && w.id <= last)
      .map((w) => spelled.get(w.id) ?? w.word)
      .join(" ");
  const placed = cutPieces(transcript.data, pieces);
  const clips = input.assets.map((a) => ({
    ref: a.ref,
    seconds: a.kind === "video" ? a.seconds : null,
  }));
  const shown = new Set(
    cutCovers(plan.data, transcript.data, placed, clips)
      .filter((c) => c.frames > 0)
      .map((c) => c.index),
  );
  const kept = (id: number) => pieces.some((p) => id >= p.first && id <= p.last);

  return {
    player,
    seconds: cutSeconds(placed),
    recordingSeconds: transcript.data.seconds,
    idea: plan.data.idea,
    request: plan.data.request,
    lines: placed.map((piece) => ({
      frame: piece.from,
      at: clock(piece.from / EDIT_FPS),
      text: text(piece.first, piece.last),
      why: pieces.find((p) => p.first === piece.first)?.why ?? "",
      covers: covers
        .filter((c, i) => shown.has(i) && c.first >= piece.first && c.first <= piece.last)
        .map((c) => ({
          ref: c.asset,
          words: text(c.first, c.last),
          shows: c.shows,
          related: c.link === "related",
        })),
    })),
    phrases: transcript.data.phrases
      .filter((p) => p.words.length > 0)
      .map((phrase) => {
        const runs: CameraPhrase["runs"] = [];
        for (const word of phrase.words) {
          const last = runs.at(-1);
          const stays = kept(word.id);
          const said = spelled.get(word.id) ?? word.word;
          if (last?.kept === stays) last.text += ` ${said}`;
          else runs.push({ text: said, kept: stays });
        }
        return { at: clock(phrase.start), runs };
      }),
    removed: plan.data.removed,
    doubts: plan.data.doubts,
  };
}
