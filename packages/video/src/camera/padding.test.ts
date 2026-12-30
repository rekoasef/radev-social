import { describe, expect, it } from "vitest";
import type { Transcript } from "../transcript";
import { asksLength, cutPadding } from "./padding";

/** A talk of one phrase, a word every `pace` seconds. */
const talk = (text: string, pace = 0.3): Transcript =>
  ({
    seconds: text.split(" ").length * pace + 1,
    phrases: [
      {
        start: 0,
        end: text.split(" ").length * pace,
        words: text.split(" ").map((word, id) => ({
          id,
          word,
          start: id * pace,
          end: id * pace + pace * 0.9,
        })),
      },
    ],
  }) as unknown as Transcript;
const all = (t: Transcript) => ({
  pieces: [{ first: 0, last: (t.phrases[0]?.words.length ?? 1) - 1, why: "Todo." }],
});
const found = (text: string, pace?: number, anyLength = false) => {
  const said = talk(text, pace);
  return cutPadding(all(said), said, { anyLength });
};

describe("what makes a cut long (ADR 0054)", () => {
  it("finds the filler, and not the word that says something", () => {
    expect(found("Así que, bueno, quiero los subtítulos.")).toEqual([
      expect.stringContaining("«bueno,» (palabra 2)"),
    ]);
    expect(found("Es, o sea, un editor.")[0]).toContain("«o sea,» (palabra 1)");
    expect(found("Hacemos un corte bueno, rápido y barato.")).toEqual([]);
  });

  it("finds the same start said twice, once", () => {
    const twice = found("La idea es que entienda. La idea es que aparezca.");
    expect(twice).toEqual([expect.stringMatching(/«La idea es que» está dos veces.*0 y 5/)]);
    expect(found("La idea es que entienda y que aparezca.")).toEqual([]);
  });

  it("only looks at the words that stay", () => {
    const said = talk("Bueno, la idea es que entienda. La idea es que aparezca.");
    const cut = { pieces: [{ first: 6, last: 10, why: "Una sola." }] };
    expect(cutPadding(cut, said, { anyLength: false })).toEqual([]);
  });

  it("asks to shorten a long one, unless the client chose the length", () => {
    const text = Array.from({ length: 60 }, (_, i) => `palabra${i}`).join(" ");
    expect(found(text, 1)[0]).toMatch(/dura \d+ s y apunta a entre 25 y 32/);
    expect(found(text, 1, true)).toEqual([]);
    expect(found(text, 0.4)).toEqual([]);
    for (const brief of ["Que dure 60 segundos", "un video de 45s", "de un minuto"]) {
      expect(asksLength(brief)).toBe(true);
    }
    for (const brief of ["Quiero un video premium", "Tengo 3 servicios"]) {
      expect(asksLength(brief)).toBe(false);
    }
  });
});
