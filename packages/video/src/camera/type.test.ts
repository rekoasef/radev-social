import { describe, expect, it } from "vitest";
import {
  behindBlock,
  besideBlock,
  CAMERA_TYPES,
  cameraTypeSchema,
  faceWidth,
  HOOK_TOP,
  hookBlock,
  hookSide,
  sideBlock,
  sideSize,
  signText,
  splitText,
  typeBlock,
  typePair,
} from "./type";

const FRAME = { width: 1080, height: 1920 };
const PAIRS = Object.entries(CAMERA_TYPES);
const TEXTS = [
  "SÍ",
  "Lo primero que vas a tirar",
  "¿Para tirar o para siempre?",
  "3 errores que te hacen perder clientes, y cómo evitarlos sin gastar de más hoy",
  "MMMMMMMM MMMMMMMM MMMM",
];

describe("the types of the texts (ADR 0047)", () => {
  it("splits a phrase where it reads well, without losing a word", () => {
    expect(splitText("Lo primero que vas a tirar")).toEqual(["Lo primero", "que vas a tirar"]);
    expect(splitText("Escribinos por WhatsApp")).toEqual(["Escribinos", "por WhatsApp"]);
    // The title does not end hanging on a word that leads to the next one.
    for (const text of TEXTS.filter((t) => t.split(" ").length > 2)) {
      for (const title of ["first", "last"] as const) {
        const parts = splitText(text, title);
        expect(parts?.join(" ")).toBe(text);
        expect(parts?.[0]).not.toMatch(/ (que|a|de|o|y)$/);
      }
    }
  });

  it("cuts it where a part starts, and leaves no word alone in a line", () => {
    expect(splitText("Lo primero que vas a tirar", "last")).toEqual([
      "Lo primero",
      "que vas a tirar",
    ]);
    const long = typeBlock("Lo primero que vas a tirar", CAMERA_TYPES.editorial, {
      width: 400,
      height: 900,
      short: 1080,
    });
    expect(long.lines.map((l) => l.text)).not.toContain("que");
  });

  it("leaves one or two words as a title, but for one that only leads to the other", () => {
    expect(splitText("Basura")).toBeNull();
    expect(splitText("Mis manos", "first")).toBeNull();
    expect(splitText("Doble costura", "last")).toBeNull();
    expect(splitText("para siempre", "last")).toEqual(["para", "siempre"]);
  });

  it("fits every text in its box, in every pair", () => {
    const box = { width: 940, height: 400, short: 1080 };
    for (const [, pair] of PAIRS) {
      for (const text of TEXTS) {
        const block = typeBlock(text, pair, box);
        expect(block.width).toBeLessThanOrEqual(box.width + 0.01);
        expect(block.height).toBeLessThanOrEqual(box.height + 0.01);
        expect(block.lines.map((l) => l.text).join(" ")).toBe(text);
        for (const line of block.lines) {
          expect(faceWidth(line.text, pair[line.part]) * line.size).toBeLessThanOrEqual(
            block.width + 0.01,
          );
        }
      }
    }
  });

  it("puts the title last behind the person, against the head", () => {
    const block = behindBlock("Lo primero que vas a tirar", "impact", FRAME);
    expect(block.lines[0]?.part).toBe("second");
    expect(block.lines.at(-1)?.part).toBe("title");
    expect(block.height).toBeLessThanOrEqual(FRAME.height * 0.2 + 0.01);
    // Nor its last line short: the head would cover it.
    for (const type of cameraTypeSchema.options.filter((t) => t !== "brand")) {
      expect(behindBlock("Lo primero que vas a tirar", type, FRAME).lines.at(-1)?.text).toBe(
        "que vas a tirar",
      );
    }
    // A short title behind a head would not be read: the whole phrase goes in the title's type.
    expect(behindBlock("para siempre", "impact", FRAME).lines).toHaveLength(2);
    expect(behindBlock("mis manos", "impact", FRAME).lines.every((l) => l.part === "title")).toBe(
      true,
    );
    // The brand's is all of one type.
    expect(new Set(behindBlock("Mis dos manos", "brand", FRAME).lines.map((l) => l.part))).toEqual(
      new Set(["title"]),
    );
  });

  it("makes the text at the start fit over the head, down to a size that still reads", () => {
    const pair = CAMERA_TYPES.impact;
    const text = "Lo primero que vas a tirar";
    const over = (room: number | null) => hookBlock(text, pair, room, FRAME);
    expect(over(0.27).height).toBeLessThanOrEqual((0.27 - HOOK_TOP) * FRAME.height + 0.01);
    expect(over(0.27).size).toBeLessThanOrEqual(over(null).size);
    expect(over(0.05)).toEqual(over(0.1));
  });

  it("puts it beside an upright recording in a wide video, and nowhere else", () => {
    const wide = { width: 1920, height: 1080 };
    const side = hookSide({ width: 1080, height: 1920 }, wide);
    if (!side) throw new Error("no room");
    // It ends before the recording starts.
    expect(side.left + side.width).toBeLessThan((1 - 1080 / 1920 / (1920 / 1080)) / 2);
    expect(hookSide({ width: 1920, height: 1080 }, wide)).toBeNull();
    expect(hookSide({ width: 1080, height: 1920 }, FRAME)).toBeNull();
    for (const pair of Object.values(CAMERA_TYPES)) {
      const block = sideBlock("Lo primero que vas a tirar al comprar ropa", pair, side, wide);
      expect(block.width).toBeLessThanOrEqual(side.width * wide.width + 0.01);
      expect(block.height).toBeLessThanOrEqual(wide.height * 0.62 + 0.01);
    }
    for (const type of cameraTypeSchema.options) {
      const block = besideBlock("Diferencias", type, side, wide);
      expect(block.width).toBeLessThanOrEqual(side.width * wide.width + 0.01);
    }
  });

  it("makes the brand's type smaller in that strip when the text is long", () => {
    const wide = { width: 1920, height: 1080 };
    const side = { left: 0.025, width: 0.29 };
    expect(sideSize("Hola", side, wide, 132)).toBe(132);
    const long = "Por qué la bolsa que te dan en el local termina en la basura";
    expect(sideSize(long, side, wide, 132)).toBeLessThan(110);
    expect(sideSize("Extraordinariamente", side, wide, 132)).toBeLessThan(60);
  });

  it("splits only the long signs, and none in the brand's type", () => {
    expect(signText("Cómo se hace", "impact")).toEqual({ title: "Cómo se hace", second: null });
    expect(signText("Lo que nadie te dice", "impact").second).not.toBeNull();
    expect(signText("Lo que nadie te dice", "brand").second).toBeNull();
  });

  it("has a pair for each type but the brand's", () => {
    for (const type of cameraTypeSchema.options) {
      expect(typePair(type) === null).toBe(type === "brand");
    }
  });
});
