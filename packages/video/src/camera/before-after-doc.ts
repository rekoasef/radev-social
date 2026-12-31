// What the operator chooses of the «antes y después» (./before-after), apart: the plan keeps it.
import type { EditFormat } from "@radev/core";
import { z } from "zod";

/** Next to the video, in the folder that is kept when the originals are deleted. */
export const BEFORE_AFTER_FILE = "render/antes-despues.mp4";

export const BEFORE_AFTER_TITLE_MAX = 28;
export const BEFORE_AFTER_CALL_MAX = 34;

const title = z.string().trim().min(1).max(BEFORE_AFTER_TITLE_MAX);

export const beforeAfterSchema = z.object({
  /** The two lines over the videos. */
  top: title,
  bottom: title,
  /** What to ask of who watches it («Comentá EDITAR»); null: nothing. */
  call: z.string().trim().min(1).max(BEFORE_AFTER_CALL_MAX).nullable(),
});
export type BeforeAfter = z.infer<typeof beforeAfterSchema>;

export const DEFAULT_BEFORE_AFTER: BeforeAfter = {
  top: "Lo grabé así",
  bottom: "y quedó así",
  call: null,
};

export const sameBeforeAfter = (a: BeforeAfter | null, b: BeforeAfter | null): boolean =>
  a === b || (!!a && !!b && a.top === b.top && a.bottom === b.bottom && a.call === b.call);

/** Two vertical videos side by side: in a horizontal one there is no room to read either. */
export const canBeforeAfter = (format: EditFormat): boolean => format === "9x16";
