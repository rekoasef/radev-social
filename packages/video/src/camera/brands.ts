import type { Transcript } from "../transcript";

// An edit without a brand whose recording names one (ADR 0053, D1): the AI knows nothing of it
// (voice, prices, cases) and cannot write about it, as in the first real test, where «Lumus» was
// said three times. The panel says so.

/** The letters of a word, without accents, signs or case. */
const letters = (text: string) =>
  text
    .normalize("NFD")
    .replace(/[^\p{L}\p{N}]/gu, "")
    .toLowerCase();

/** The brands whose name is said in the recording, in the order given; a name of several words, said together. */
export function brandsNamedIn(transcript: Transcript, names: readonly string[]): string[] {
  const said = transcript.phrases.flatMap((p) => p.words.map((w) => letters(w.word)));
  return names.filter((name) => {
    const parts = name.split(/\s+/).map(letters).filter(Boolean);
    if (parts.length === 0) return false;
    return said.some((_, i) => parts.every((part, j) => said[i + j] === part));
  });
}
