import { describe, expect, it } from "vitest";
import type { Transcript } from "../transcript";
import { brandsNamedIn } from "./brands";

const said = (text: string): Transcript => ({
  seconds: 10,
  phrases: [
    {
      start: 0,
      end: 10,
      words: text.split(" ").map((word, id) => ({ id, word, start: id, end: id + 1 })),
    },
  ],
});

describe("the brands named in a recording (ADR 0051, D1)", () => {
  it("finds a name said, whatever its accents, case or punctuation", () => {
    const talk = said("que aparezca una frase que diga Lumus, acá atrás");
    expect(brandsNamedIn(talk, ["RAdev", "Lumus"])).toEqual(["Lumus"]);
    expect(brandsNamedIn(said("probando el lúmus."), ["Lumus"])).toEqual(["Lumus"]);
  });

  it("needs every word of a longer name, together", () => {
    expect(brandsNamedIn(said("la casa de pastas abre"), ["Casa de Pastas"])).toEqual([
      "Casa de Pastas",
    ]);
    expect(brandsNamedIn(said("la casa vende pastas"), ["Casa de Pastas"])).toEqual([]);
  });

  it("finds nothing when no brand is said", () => {
    expect(brandsNamedIn(said("hoy vamos a probar"), ["RAdev", "Lumus", " "])).toEqual([]);
  });
});
