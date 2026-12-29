// The numbers a text says, in figures or in words: none is ever made up (rule 9).
import { letters } from "./letters";

/** Number words a person says, to find in what was said a number the AI wrote with digits. */
const NUMBER_WORDS: Record<string, number> = {
  cero: 0,
  uno: 1,
  una: 1,
  un: 1,
  dos: 2,
  tres: 3,
  cuatro: 4,
  cinco: 5,
  seis: 6,
  siete: 7,
  ocho: 8,
  nueve: 9,
  diez: 10,
  once: 11,
  doce: 12,
  trece: 13,
  catorce: 14,
  quince: 15,
  dieciseis: 16,
  diecisiete: 17,
  dieciocho: 18,
  diecinueve: 19,
  veinte: 20,
  treinta: 30,
  cuarenta: 40,
  cincuenta: 50,
  cien: 100,
  ciento: 100,
  mil: 1000,
};

/** «un», «una», «uno»: in a text they are almost always an article, not a number. */
const ARTICLES = new Set(["un", "una", "uno"]);

/**
 * The numbers in a text, written with digits or in words («tres», «3»). `articles`: «una» counts
 * as 1 (in what was said, so a «1» the AI wrote can be found).
 */
export function numbersIn(text: string, articles: boolean): Set<string> {
  const found = new Set<string>();
  for (const match of text.matchAll(/\d+(?:[.,]\d+)*/g)) found.add(match[0].replace(/[.,]/g, ""));
  for (const word of text.split(/\s+/)) {
    const clean = letters(word);
    const n = NUMBER_WORDS[clean];
    if (n !== undefined && (articles || !ARTICLES.has(clean))) found.add(String(n));
  }
  return found;
}
