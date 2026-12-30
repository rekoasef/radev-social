import type { Transcript } from "../transcript";
import { cutPieces, cutSeconds } from "./cut";
import type { CameraCut } from "./plan";

// What makes a cut long without adding anything (ADR 0054): words of filler, the same start said
// twice, more seconds than a short video holds. It is told to the AI once, for its first cut; it
// never stops a cut, because whether a sentence adds something is a judgement.

/** What an on-camera short aims for when the client asked for no length, in seconds. */
export const CAMERA_AIM = { from: 25, to: 32 } as const;
/** Over this, the AI is asked to look at its cut again. */
const TOO_LONG = 36;
/** Words said again in the same order that count as a repeated start. */
const REPEATED_WORDS = 4;

const FILLERS = ["o sea", "digamos", "eh", "ehh", "em", "este bueno"].map((f) => f.split(" "));
/** «Bueno» is filler only where a sentence starts: «un corte bueno» says something. */
const BEFORE_BUENO = new Set(["que", "y", "pero", "entonces"]);

const plain = (word: string) =>
  word
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
const ends = (word: string) => /[.!?…]$/.test(word.trim());

/** Whether the client said how long the video has to be: then that is what counts. */
export const asksLength = (brief: string): boolean =>
  /\d+\s*(s|seg|segs|segundos?|min|mins|minutos?)\b|\bminuto\b|sin cortar|todo lo que (digo|dije)/i.test(
    brief,
  );

/** What can go from a cut, in words the AI understands (empty = nothing to say). */
export function cutPadding(
  plan: Pick<CameraCut, "pieces">,
  transcript: Transcript,
  { anyLength }: { anyLength: boolean },
): string[] {
  const words = transcript.phrases.flatMap((p) => p.words);
  const kept = plan.pieces.flatMap((piece, n) =>
    words
      .filter((w) => w.id >= piece.first && w.id <= piece.last)
      .map((w) => ({ ...w, letters: plain(w.word), piece: n })),
  );
  const found: string[] = [];
  const quote = (from: number, count: number) =>
    kept
      .slice(from, from + count)
      .map((w) => w.word)
      .join(" ");

  for (const [i, word] of kept.entries()) {
    const before = kept[i - 1];
    const starts = !before || before.piece !== word.piece || ends(before.word);
    const comma = /,$/.test(word.word) && BEFORE_BUENO.has(before?.letters ?? "");
    const filler = FILLERS.find((f) => f.every((part, k) => kept[i + k]?.letters === part));
    const count = filler?.length ?? (word.letters === "bueno" && (starts || comma) ? 1 : 0);
    if (count > 0) {
      found.push(`«${quote(i, count)}» (palabra ${word.id}) es una muletilla: sacala.`);
    }
  }

  const seen = new Map<string, number>();
  for (let i = 0; i + REPEATED_WORDS <= kept.length; i++) {
    const run = kept.slice(i, i + REPEATED_WORDS);
    const key = run.map((w) => w.letters).join(" ");
    const first = seen.get(key);
    if (first === undefined) {
      seen.set(key, i);
      continue;
    }
    if (i < first + REPEATED_WORDS) continue;
    found.push(
      `«${quote(i, REPEATED_WORDS)}» está dos veces (palabras ${kept[first]?.id} y ${kept[i]?.id}): dejá una sola.`,
    );
    i += REPEATED_WORDS - 1;
  }

  const seconds = cutSeconds(cutPieces(transcript, plan.pieces));
  if (!anyLength && seconds > TOO_LONG) {
    found.push(
      `El video dura ${Math.round(seconds)} s y apunta a entre ${CAMERA_AIM.from} y ${CAMERA_AIM.to}. Sacá lo que no suma una idea nueva: lo que ya se entendió, lo que se ve en pantalla y los comentarios al pasar. Si algo de lo que queda es imprescindible, dejalo aunque se pase un poco.`,
    );
  }
  return found;
}
