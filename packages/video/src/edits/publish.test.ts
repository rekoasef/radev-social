import { describe, expect, it } from "vitest";
import { bigWidth } from "../camera/big";
import type { CameraVideoProps } from "../camera/props";
import { cameraTypeSchema } from "../camera/type";
import type { EditTranscriptDoc } from "../transcript";
import { EDIT_SIZE } from "./framing";
import {
  COVER_LINE,
  cameraSpoken,
  checkPublishText,
  cleanCameraProps,
  coverFrame,
  coverTitleLayout,
  coverTypeBlock,
  hashtagsFrom,
  publishAnswerSchema,
  publishFullText,
  publishKnownFigures,
  publishPrompt,
  takesSpoken,
} from "./publish";

const text = {
  title: "La bolsa que nadie tira",
  description: "La de tela se usa todos los días. Desde 12.500 la tenés con tu marca.",
  hashtags: ["#bolsas", "#packaging", "#tela"],
};

describe("the text to publish (ADR 0045)", () => {
  it("only says numbers that are in the video, the data or the brand", () => {
    const known = publishKnownFigures(["Son tres diferencias.", null, "Desde $12.500"]);
    expect(checkPublishText(text, known)).toEqual([]);
    expect(checkPublishText({ ...text, title: "3 diferencias" }, known)).toEqual([]);
    const [problem] = checkPublishText({ ...text, title: "El 90 % la tira" }, known);
    expect(problem).toContain("«90»");
  });

  it("keeps the hashtags apart, however they are typed", () => {
    expect(hashtagsFrom("bolsas, #tela  ##tela #diseño")).toEqual(["#bolsas", "#tela", "#diseño"]);
    expect(checkPublishText({ ...text, description: "Mirá #bolsas" }, ["12500"])).not.toEqual([]);
    expect(publishAnswerSchema.safeParse({ ...text, hashtags: ["#a b"] }).success).toBe(false);
    expect(publishFullText(text)).toBe(
      `${text.title}\n\n${text.description}\n\n#bolsas #packaging #tela`,
    );
    expect(publishFullText({ ...text, description: "", hashtags: [] })).toBe(text.title);
  });

  it("reads what stayed in the cut, not what went out", () => {
    const words = ["bueno", "la", "bolsa", "de", "tela"].map((word, id) => ({
      id,
      word,
      start: id,
      end: id + 0.5,
    }));
    const transcript: EditTranscriptDoc = {
      assetId: "a",
      ref: "v1",
      seconds: 6,
      phrases: [{ start: 0, end: 5, words }],
    };
    const plan = {
      pieces: [
        { first: 1, last: 2, why: "" },
        { first: 3, last: 4, why: "" },
      ],
      spelling: [{ id: 2, word: "Bolsa" }],
      strong: [],
    };
    expect(cameraSpoken(plan, transcript)).toBe("la Bolsa\nde tela");
  });

  it("reads the narration, the texts and the voice uploaded in one made from takes", () => {
    const scene = {
      asset: "v1",
      from: 0,
      seconds: 3,
      say: "Llegás y ya estás.",
      title: "A la playa",
      chips: [],
      keepSound: false,
      why: "",
    };
    const plan = { scenes: [scene], end: { title: "Reservá", cta: "Escribinos" } };
    expect(takesSpoken(plan, "9x16", null)).toBe(
      "Llegás y ya estás. [en pantalla: A la playa]\n[al final: Reservá · Escribinos]",
    );
    const words = [{ word: "hola", start: 0, end: 1 }];
    const voice = {
      source: "uploaded" as const,
      parts: [{ text: "", audio: "a.wav", seconds: 1, words }],
    };
    expect(takesSpoken(plan, "9x16", voice)).toMatch(/^hola\n/);
  });

  it("asks for a change only with a text to change", () => {
    expect(publishPrompt({ note: "más corto", hasCurrent: true })).toContain("texto-actual.txt");
    expect(publishPrompt({ note: "más corto", hasCurrent: false })).not.toContain("texto-actual");
  });
});

describe("the cover (ADR 0045)", () => {
  const titles = [
    "Hola",
    "La bolsa que nadie tira",
    "Bolsa de tela o de plástico: tres diferencias que se notan",
    "Por qué las remeras que compramos se deforman a los dos lavados, siempre",
    "WWWWWWWWWWWWWWWWWWWWWWWW MMMMMMMMMMMMMMMMMMMMMMMM",
  ];
  it.each(titles)("fits the title in both formats: %s", (title) => {
    for (const format of ["9x16", "16x9"] as const) {
      const layout = coverTitleLayout(title, format);
      const all = [...layout.head, ...layout.lines];
      const frame = EDIT_SIZE[format];
      expect(all.join(" ")).toBe(title.replace(":", ""));
      for (const line of all) {
        expect(bigWidth(line) * layout.size).toBeLessThanOrEqual(frame.width * 0.87);
      }
      expect(layout.bottom - all.length * layout.size * COVER_LINE).toBeGreaterThan(
        frame.height * 0.4,
      );
    }
  });

  it("does not leave a short word alone on its line", () => {
    const title = "Bolsa de tela o de plástico: 3 diferencias que vas a notar";
    expect(coverTitleLayout(title, "9x16").lines).toEqual(["3 diferencias", "que vas", "a notar"]);
  });

  it("ends the title where a vertical cover is still seen cropped to 3:4", () => {
    const { bottom } = coverTitleLayout("La bolsa", "9x16");
    expect(bottom).toBeLessThan((1920 + 1440) / 2);
  });

  it("takes the frame on screen, without going past the end", () => {
    expect(coverFrame(2, 300)).toBe(60);
    expect(coverFrame(99, 300)).toBe(299);
    expect(coverFrame(-1, 300)).toBe(0);
  });

  it("takes off everything written on the video", () => {
    const clean = cleanCameraProps({
      covers: [{ mark: { at: 1, box: [0, 0, 1, 1] } }],
      captions: { settings: { show: true, y: 0.7, size: "medium" }, words: [] },
      hook: { text: "x", frames: 3 },
      closing: { from: 1, frames: 9, text: "x", logo: null },
      sound: { make: { seconds: 3, music: null, effects: null }, takes: 0.2 },
    } as unknown as CameraVideoProps);
    expect(clean).toMatchObject({
      hook: null,
      behind: [],
      closing: null,
      covers: [{ mark: null }],
      captions: { settings: { show: false } },
      sound: { music: null, takes: 0 },
    });
  });
});

describe("the cover in the types of the video (ADR 0047)", () => {
  const long = "Packaging de tela: lo primero que vas a tirar cuando compres ropa nueva";

  it("fits with every pair, in both formats, and loses no word", () => {
    for (const type of cameraTypeSchema.options) {
      for (const format of ["9x16", "16x9"] as const) {
        for (const title of ["La bolsa", "3 diferencias que vas a notar", long]) {
          const made = coverTypeBlock(title, type, format);
          if (type === "brand") {
            expect(made).toBeNull();
            continue;
          }
          const frame = EDIT_SIZE[format];
          expect(made?.block.width).toBeLessThanOrEqual(frame.width * 0.87);
          expect(made?.block.height).toBeLessThanOrEqual(frame.height * 0.47);
          const text = made?.block.lines.map((line) => line.text).join(" ");
          expect(text?.replace(":", "")).toBe(title.replace(":", ""));
        }
      }
    }
  });

  it("cuts at the colon, and does not draw it", () => {
    const lines = coverTypeBlock("Packaging: lo primero que tirás", "impact", "9x16")?.block.lines;
    expect(lines?.filter((l) => l.part === "title").map((l) => l.text)).toEqual(["Packaging"]);
    const title = coverTypeBlock(long, "editorial", "9x16")?.block.lines.filter(
      (l) => l.part === "title",
    );
    expect(title?.map((l) => l.text).join(" ")).toBe("Packaging de tela");
  });

  it("does not leave a number alone on its line", () => {
    const lines = coverTypeBlock("3 diferencias que vas a notar", "impact", "9x16")?.block.lines;
    expect(lines?.[0]?.text).toBe("3 diferencias");
  });
});
