import { describe, expect, it } from "vitest";
import { isRecreation, recreationPrompt } from "../src";

const narrations = [
  "El 14 de abril de 1912 el barco navegaba de noche por el Atlántico Norte.",
  "En la cubierta, un cuchillo con sangre en el suelo.",
  "Nadie supo nunca de quién era.",
];
const input = {
  topic: "El misterio del cuchillo del Titanic",
  summary: "En 1912, a bordo del Titanic, apareció un cuchillo en la cubierta.",
  narrations,
  scene: 1,
};

describe("recreationPrompt", () => {
  it("lleva el tema, el contexto, la escena y sus vecinas", () => {
    const p = recreationPrompt(input);
    expect(p).toContain("Tema del video: El misterio del cuchillo del Titanic");
    expect(p).toContain("solo para saber la época y el lugar");
    expect(p).toContain("En 1912, a bordo del Titanic");
    expect(p).toContain("esta escena: «En la cubierta, un cuchillo con sangre en el suelo.»");
    expect(p).toContain("justo antes (contexto): «El 14 de abril de 1912");
    expect(p).toContain("justo después (contexto): «Nadie supo nunca");
  });

  it("pone las reglas: nada nuevo, ninguna cara real, sin texto, 3:2 con lo importante al centro", () => {
    const p = recreationPrompt(input);
    expect(p).toMatch(/Nada que la narración no diga/);
    expect(p).toMatch(/Nunca la cara de una persona real/);
    expect(p).toMatch(/Sin texto, letras, números, logos ni marcas de agua/);
    expect(p).toMatch(/3:2, con lo importante en el centro/);
    expect(p).toMatch(/Foto documental de archivo/);
  });

  it("la primera y la última escena no inventan vecinas; sin resumen no hay contexto", () => {
    const first = recreationPrompt({ ...input, scene: 0, summary: undefined });
    expect(first).not.toContain("justo antes");
    expect(first).not.toContain("Contexto");
    expect(recreationPrompt({ ...input, scene: 2 })).not.toContain("justo después");
  });

  it("una escena que no existe es un error", () => {
    expect(() => recreationPrompt({ ...input, scene: 3 })).toThrow(/escena 4/);
  });
});

describe("isRecreation", () => {
  it("solo con la marca", () => {
    expect(isRecreation({ recreation: true })).toBe(true);
    expect(isRecreation({})).toBe(false);
  });
});
