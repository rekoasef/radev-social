import { describe, expect, it } from "vitest";
import { scriptRequests } from "./video-requests";

describe("scriptRequests", () => {
  it("gives the notes of the script, once each and in order", () => {
    const back = (office: "scripting" | "voicing", note: unknown) =>
      ({ kind: "return", office, data: { note } }) as const;
    expect(
      scriptRequests([
        back("scripting", "Más corto."),
        back("voicing", "Otra voz."),
        back("scripting", " Más corto. "),
        back("scripting", null),
        { kind: "office", office: "scripting", data: { note: "no es un pedido" } },
        back("scripting", "Sin preguntas."),
      ]),
    ).toEqual(["Más corto.", "Sin preguntas."]);
  });
});
