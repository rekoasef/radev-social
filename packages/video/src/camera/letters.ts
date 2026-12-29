/** The letters of a word, without accents or signs: what a correction cannot change. */
export const letters = (word: string) =>
  word
    .normalize("NFD")
    .replace(/[^\p{L}\p{N}]/gu, "")
    .toLowerCase();
