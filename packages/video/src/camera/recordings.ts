// Several recordings in one on-camera video (ADR 0037, C10): sitting for a part, standing for
// another. Their transcripts go one after the other on a single timeline, with the words numbered
// all along, so the cut, the captions, the takes and the texts work as with one. Only what shows or
// hears a piece needs to know which recording it is from. No I/O.
import { type EditTranscriptDoc, editTranscriptDocSchema, type Transcript } from "../transcript";
import type { CameraPlanDoc } from "./plan";

/** One recording on the joined timeline: it starts at `from` (whole seconds) and lasts `seconds`. */
export type RecordingPart = { assetId: string; ref: string; from: number; seconds: number };

/** The recordings of a transcript; one that came from a single recording has it at 0. */
export const recordingParts = (transcript: EditTranscriptDoc): RecordingPart[] =>
  transcript.parts ?? [
    { assetId: transcript.assetId, ref: transcript.ref, from: 0, seconds: transcript.seconds },
  ];

/** What was recorded, without the space left between recordings. */
export const recordedSeconds = (transcript: EditTranscriptDoc): number =>
  recordingParts(transcript).reduce((sum, part) => sum + part.seconds, 0);

/** The place of the recording that is on a second of the joined timeline. */
export function partIndexAt(parts: readonly { from: number }[], second: number): number {
  let index = 0;
  for (const [i, part] of parts.entries()) if (part.from <= second) index = i;
  return index;
}

/** The transcripts of the recordings, in order, as one. A single one stays as it is. */
export function joinTranscripts(
  heard: readonly { assetId: string; ref: string; transcript: Transcript }[],
): EditTranscriptDoc {
  const [first] = heard;
  if (!first) throw new Error("No recordings to join.");
  const parts: RecordingPart[] = [];
  const phrases: Transcript["phrases"] = [];
  let from = 0;
  let id = 0;
  for (const { assetId, ref, transcript } of heard) {
    const { seconds } = transcript;
    parts.push({ assetId, ref, from, seconds });
    for (const phrase of transcript.phrases) {
      phrases.push({
        start: phrase.start + from,
        end: phrase.end + from,
        words: phrase.words.map((word) => ({
          id: id++,
          word: word.word,
          start: word.start + from,
          end: word.end + from,
        })),
      });
    }
    // A second apart, on a whole one: the frames of each recording stay exact.
    from = Math.ceil(from + seconds) + 1;
  }
  const last = parts.at(-1) as RecordingPart;
  return editTranscriptDocSchema.parse({
    seconds: last.from + last.seconds,
    phrases,
    assetId: first.assetId,
    ref: first.ref,
    ...(parts.length > 1 ? { parts } : {}),
  });
}

/** The other way: what was heard in each recording, on its own timeline, not to listen again. */
export function splitTranscript(
  transcript: EditTranscriptDoc,
): { assetId: string; ref: string; transcript: Transcript }[] {
  const parts = recordingParts(transcript);
  return parts.map((part, i) => ({
    assetId: part.assetId,
    ref: part.ref,
    transcript: {
      seconds: part.seconds,
      phrases: transcript.phrases
        .filter((phrase) => partIndexAt(parts, phrase.start) === i)
        .map((phrase) => ({
          start: phrase.start - part.from,
          end: phrase.end - part.from,
          words: phrase.words.map((word) => ({
            ...word,
            start: word.start - part.from,
            end: word.end - part.from,
          })),
        })),
    },
  }));
}

/** The recordings a cut was made with. */
export const planRecordings = (plan: Pick<CameraPlanDoc, "assetId" | "recordings">): string[] =>
  plan.recordings ?? [plan.assetId];

/**
 * Whether the word numbers of a cut are the ones of this transcript: made with the same recordings
 * in the same order. One added at the end only adds words, so the cut goes on being good.
 */
export function sameRecordings(
  plan: Pick<CameraPlanDoc, "assetId" | "recordings">,
  transcript: EditTranscriptDoc,
): boolean {
  const now = recordingParts(transcript).map((part) => part.assetId);
  return planRecordings(plan).every((id, i) => now[i] === id);
}

/** Where the face is in a recording, if the operator marked it. */
export const markedFace = (plan: Pick<CameraPlanDoc, "assetId" | "face" | "faces">, id: string) =>
  id === plan.assetId ? plan.face : plan.faces?.[id];

/** Marks the face in one of the recordings. */
export const setFace = (
  plan: CameraPlanDoc,
  id: string,
  face: { x: number; y: number },
): CameraPlanDoc =>
  id === plan.assetId ? { ...plan, face } : { ...plan, faces: { ...plan.faces, [id]: face } };
