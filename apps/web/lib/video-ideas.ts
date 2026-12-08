import { isDoneTopic, VIDEO_IDEA_MODES, type VideoIdea, type VideoIdeaMode } from "@radev/core";
import type { VideoIdeaRequest } from "@radev/db";

// What "Nuevo video" shows of the requests for topic ideas: what is on its way, what failed and
// the ideas of the last answer of each button that do not have a video yet.

export const IDEA_MODE_LABELS: Record<VideoIdeaMode, string> = {
  generate: "Proponer ideas",
  research: "Investigar temas",
};

export type IdeaBoard = {
  waiting: { mode: VideoIdeaMode; started: boolean }[];
  /** Only when the latest request of a button failed. */
  failed: { mode: VideoIdeaMode; error: string }[];
  /** The newest answer first. */
  groups: { mode: VideoIdeaMode; id: string; ideas: VideoIdea[] }[];
  /** Ideas left out because they are already done. */
  hidden: number;
};

type Row = Pick<VideoIdeaRequest, "id" | "mode" | "status" | "error" | "ideas" | "createdAt">;

/** `requests`: newest first. `done`: topics of the videos made and the ones marked by hand. */
export function ideaBoard(requests: readonly Row[], done: readonly string[] = []): IdeaBoard {
  const board: IdeaBoard = { waiting: [], failed: [], groups: [], hidden: 0 };
  const answered: Row[] = [];
  for (const mode of VIDEO_IDEA_MODES) {
    const ofMode = requests.filter((r) => r.mode === mode);
    const latest = ofMode[0];
    if (latest?.status === "queued" || latest?.status === "running") {
      board.waiting.push({ mode, started: latest.status === "running" });
    } else if (latest?.status === "failed") {
      board.failed.push({ mode, error: latest.error ?? "No se pudo." });
    }
    const last = ofMode.find((r) => r.status === "succeeded");
    if (last) answered.push(last);
  }
  board.groups = answered
    .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
    .map(({ mode, id, ideas }) => {
      const open = ideas.filter((idea) => !isDoneTopic(idea.topic, done));
      board.hidden += ideas.length - open.length;
      return { mode, id, ideas: open };
    })
    .filter((group) => group.ideas.length > 0);
  return board;
}
