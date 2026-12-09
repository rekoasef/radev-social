import { EDIT_ORIGINALS_KEEP_DAYS } from "@radev/core";
import type { Edit } from "@radev/db";
import { EDIT_KEPT_FOLDER } from "@radev/video";
import type { Logger } from "../logger";

// The originals of an approved edit are deleted 7 days later (ADR 0037): the whole edit's folder
// but the final video. The edit is marked first, so it can no longer be reopened while its files go.

export type CleanEditsDeps = {
  /** Approved before that date and still with their originals. */
  listDue(approvedBefore: Date): Promise<Edit[]>;
  /** False if the edit is no longer approved (reopened meanwhile) or already marked. */
  markDeleted(editId: string): Promise<boolean>;
  /** The names inside a folder of MEDIA_DIR. */
  list(path: string): Promise<string[]>;
  /** Removes a file or a folder of MEDIA_DIR. */
  remove(path: string): Promise<void>;
  now(): Date;
  log: Logger;
};

export async function cleanApprovedEdits(deps: CleanEditsDeps): Promise<string[]> {
  const due = new Date(deps.now().getTime() - EDIT_ORIGINALS_KEEP_DAYS * 24 * 60 * 60_000);
  const cleaned: string[] = [];
  for (const edit of await deps.listDue(due)) {
    if (!(await deps.markDeleted(edit.id))) continue;
    for (const name of await deps.list(`edits/${edit.id}`)) {
      if (name !== EDIT_KEPT_FOLDER) await deps.remove(`edits/${edit.id}/${name}`);
    }
    cleaned.push(edit.id);
    deps.log.info("edit originals deleted", { editId: edit.id });
  }
  return cleaned;
}
