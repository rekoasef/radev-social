import "server-only";
import { type Edit, getCurrentEditDocument, listCurrentBrandDocuments } from "@radev/db";
import {
  cameraPlanDocSchema,
  cameraSpoken,
  editPlanDocSchema,
  editTranscriptDocSchema,
  editVoiceTake,
  type PublishDoc,
  publishDocSchema,
  publishKnownFigures,
  sameRecordings,
  takesSpoken,
} from "@radev/video";
import { db } from "./db";

/** What «Para publicar» shows of an approved edit (ADR 0045). */
export async function loadPublishKit(edit: Edit): Promise<{
  latest: { version: number; doc: PublishDoc } | null;
  /** The figures the text may say: the video's, the request's, the data's and the brand's prices and cases. */
  known: string[];
}> {
  const document = (kind: Parameters<typeof getCurrentEditDocument>[2]) =>
    getCurrentEditDocument(db, edit.id, kind);
  const [publish, plan, transcript, voice, notes] = await Promise.all([
    document("publish"),
    document("plan"),
    document("transcript"),
    document("voice"),
    edit.brandId ? listCurrentBrandDocuments(db, edit.brandId) : null,
  ]);
  const doc = publishDocSchema.safeParse(publish?.data);
  let said = "";
  if (edit.kind === "camera") {
    const cut = cameraPlanDocSchema.safeParse(plan?.data);
    const words = editTranscriptDocSchema.safeParse(transcript?.data);
    if (cut.success && words.success && sameRecordings(cut.data, words.data)) {
      said = cameraSpoken(cut.data, words.data);
    }
  } else {
    const cut = editPlanDocSchema.safeParse(plan?.data);
    if (cut.success) said = takesSpoken(cut.data, edit.format, editVoiceTake(voice?.data));
  }
  return {
    latest: publish && doc.success ? { version: publish.version, doc: doc.data } : null,
    known: publishKnownFigures([
      said,
      edit.brief,
      edit.facts,
      notes?.pricing?.content ?? null,
      notes?.cases?.content ?? null,
    ]),
  };
}
