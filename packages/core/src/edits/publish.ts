// «Paquete para publicar» (ADR 0045): what is asked of the video-worker once an edit is approved.
// The text and the cover themselves (their Zod schema, prompts and checks) live in packages/video.

/** The longest note for the AI («más corto», «nombrá el envío»). */
export const MAX_PUBLISH_NOTE_CHARS = 300;

/**
 * What is being made (edits.publish_request), or why it could not be. Null when nothing is pending:
 * the kit is the edit's newest `publish` document. One at a time, the text or the cover.
 */
export type EditPublishRequest = {
  status: "working" | "failed";
  /** When it was asked (ISO): the job carries it, so a job of an older request does nothing. */
  at: string;
  /** Why it failed, for the operator. */
  message?: string;
} & (
  | { what: "text"; note: string | null }
  /** `second`: the moment of the video the cover is made from. */
  | { what: "cover"; second: number }
);
