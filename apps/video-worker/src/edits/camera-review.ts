import type { TaskImage } from "@radev/ai";
import { canRunEditJob, type EditReviewJob } from "@radev/core";
import {
  type Edit,
  type EditDocumentOut,
  type EditTransitionOutcome,
  editCondition,
} from "@radev/db";
import {
  CAMERA_REVIEW_PROMPT,
  CAMERA_REVIEW_RULES,
  type CameraVideoProps,
  cameraCatalogSchema,
  cameraPlanJson,
  cameraReviewAnswerSchema,
  cameraReviewDocSchema,
  type ReviewOffice,
  type ReviewProblem,
  reviewFrameName,
  reviewFrames,
  reviewRound,
  reviewVerdict,
  type SoundMeasure,
  soundProblems,
} from "@radev/video";
import type { EditAi } from "../ai";
import { type ComposeCameraDeps, composeCamera } from "./camera-compose";

// `edit.review` (ADR 0051): the AI's cut on camera, put together as the export would, looked at (the
// AI, on some frames) and measured (the code, on the sound). Serious problems send it back to the
// cut, up to a limit; then it opens in the operator's editor with what was found. A check that can
// not be done never stops the video: it goes on, and the document says which office was missing.

export type ReviewCameraDeps = ComposeCameraDeps & {
  getEdit(id: string): Promise<Edit | null>;
  /** The review before this one, if the cut comes from a correction. */
  currentReview(editId: string): Promise<{ data: unknown } | null>;
  ai: EditAi;
  /** Draws these frames of the video, as JPEG, in this order. */
  stills(
    props: CameraVideoProps,
    publicDir: string,
    frames: readonly number[],
  ): Promise<Uint8Array[]>;
  /** Puts together only the sound of the video and measures it. */
  sound(props: CameraVideoProps, publicDir: string): Promise<SoundMeasure>;
  removeFolder(path: string): Promise<void>;
  /** Saves the review and moves the edit: back to the cut, or on to the editor. */
  finish(
    editId: string,
    document: EditDocumentOut,
    event: "jobDone" | "sendBack",
  ): Promise<EditTransitionOutcome>;
};

export type ReviewOutcome = "skipped" | "passed" | "back";

/** Inside the edit's folder: apart from the export's files, and thrown away after. */
const SCRATCH = "review/";
const AI_TIMEOUT_MS = 5 * 60_000;

export async function reviewCameraEdit(
  deps: ReviewCameraDeps,
  job: EditReviewJob,
): Promise<ReviewOutcome> {
  const edit = await deps.getEdit(job.editId);
  if (!edit || !canRunEditJob(edit.stage, editCondition(edit), new Date())) return "skipped";
  if (edit.stage !== "checking" || edit.kind !== "camera") return "skipped";
  const folder = `edits/${edit.id}`;

  const problems: ReviewProblem[] = [];
  const done: ReviewOffice[] = [];
  let runId: string | null = null;
  let planVersion = (await deps.currentDocument(edit.id, "plan"))?.version ?? 1;
  try {
    const composed = await composeCamera(deps, edit, SCRATCH, (props) =>
      reviewFrames(props).map((f) => f.frame),
    );
    if (!composed.ok) {
      deps.log.warn("cut not reviewed", { message: composed.message });
    } else {
      planVersion = composed.planVersion;
      const { props } = composed;
      const publicDir = deps.absolute(folder);
      // One office failing does not take the other's work.
      const attempt = async (office: ReviewOffice, work: () => Promise<ReviewProblem[] | null>) => {
        try {
          const found = await work();
          if (!found) return;
          problems.push(...found);
          done.push(office);
        } catch (error) {
          deps.log.warn("office of the review not done", {
            office,
            error: error instanceof Error ? error.message : error,
          });
        }
      };
      await attempt("image", async () => {
        const catalog = cameraCatalogSchema.safeParse(
          (await deps.currentDocument(edit.id, "catalog"))?.data,
        );
        const frames = reviewFrames(props);
        const drawn = await deps.stills(
          props,
          publicDir,
          frames.map((f) => f.frame),
        );
        const images = frames.flatMap((frame, i): TaskImage[] => {
          const data = drawn[i];
          return data
            ? [{ id: `cuadro-${i + 1}`, note: reviewFrameName(frame), mime: "image/jpeg", data }]
            : [];
        });
        const answer = await deps.ai.run(edit, {
          task: "edit.check",
          prompt: CAMERA_REVIEW_PROMPT,
          files: {
            "CLAUDE.md": CAMERA_REVIEW_RULES,
            "pedido.txt": edit.brief,
            ...(composed.plan.request ? { "cambio.txt": composed.plan.request } : {}),
            "plan-actual.json": cameraPlanJson(
              composed.plan,
              catalog.success ? catalog.data : { clips: [], moments: [] },
            ),
          },
          schema: cameraReviewAnswerSchema,
          images,
          effort: "medium",
          maxTurns: 3,
          timeoutMs: AI_TIMEOUT_MS,
        });
        if (!answer.ok) {
          deps.log.warn("image not reviewed", { error: answer.error.message });
          return null;
        }
        runId = answer.runId;
        return answer.data.problems.map((p) => ({ ...p, office: "image" as const }));
      });
      await attempt("sound", async () => soundProblems(props, await deps.sound(props, publicDir)));
    }
  } finally {
    await deps.removeFolder(`${folder}/${SCRATCH.slice(0, -1)}`).catch(() => {});
  }

  const before = cameraReviewDocSchema.safeParse((await deps.currentReview(edit.id))?.data);
  const round = reviewRound(before.success ? before.data : null, planVersion);
  const verdict = reviewVerdict(problems, round);
  const outcome = await deps.finish(
    edit.id,
    {
      kind: "check",
      data: cameraReviewDocSchema.parse({ planVersion, round, done, problems, verdict }),
      origin: "office",
      generationRunId: runId,
    },
    verdict === "back" ? "sendBack" : "jobDone",
  );
  deps.log.info("camera cut reviewed", { round, verdict, done, problems: problems.length });
  if (!outcome.ok) return "skipped";
  return verdict === "back" ? "back" : "passed";
}
