import { describe, expect, it } from "vitest";
import { isDoneTopic, isSameTopic, madeVideoTopics } from "./done-topics";

describe("isSameTopic", () => {
  it.each([
    ["El apagón de Nueva York de 1977", "el apagon de nueva york de 1977"],
    [
      "El apagón de Nueva York de julio de 1977: qué lo causó",
      "La noche de 1977 en que Nueva York quedó a oscuras por un apagón",
    ],
    ["Tutankamón", "El hallazgo de la tumba de Tutankamón en el Valle de los Reyes"],
    ["D.B. Cooper", "D. B. Cooper, el hombre que saltó de un avión con el rescate"],
  ])("matches %j and %j", (a, b) => {
    expect(isSameTopic(a, b)).toBe(true);
  });

  it.each([
    ["El apagón de Nueva York de 1977", "El apagón de Nueva York de 2003"],
    ["El hundimiento del Vasa en Estocolmo", "El incendio de Estocolmo que nadie recuerda"],
    ["El mecanismo de Anticitera", "El mecanismo del reloj de Praga"],
    ["", "El mecanismo de Anticitera"],
    ["La historia real", "El caso del misterio"],
  ])("tells apart %j and %j", (a, b) => {
    expect(isSameTopic(a, b)).toBe(false);
  });
});

describe("done topics", () => {
  it("counts every video but the discarded ones", () => {
    const done = madeVideoTopics([
      { stage: "approved", topic: "El mecanismo de Anticitera", title: "Anticitera" },
      { stage: "researching", topic: "El hundimiento del Vasa", title: null },
      { stage: "archived", topic: "La expedición de Franklin", title: null },
    ]);
    expect(isDoneTopic("Anticitera, la computadora antigua", done)).toBe(true);
    expect(isDoneTopic("El hundimiento del Vasa", done)).toBe(true);
    expect(isDoneTopic("La expedición de Franklin", done)).toBe(false);
  });
});
