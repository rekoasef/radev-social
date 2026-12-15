import { describe, expect, it } from "vitest";
import type { Transcript } from "../transcript";
import { cutCovers, cutPieces, cutSeconds, wordFrame } from "./cut";
import {
  type CameraCatalog,
  type CameraPlanAnswer,
  cameraPlanDoc,
  cameraPlanDocSchema,
  checkCameraPlan,
  mergeCatalog,
  uncataloguedClips,
  withoutBadCovers,
} from "./plan";
import { cameraPlanJson, cameraTranscriptText } from "./prompts";
import { cameraVideoProps } from "./props";

/** Phrases of one word per half second, with a second of pause between them. */
function talk(...phrases: string[]): Transcript {
  let id = 0;
  let at = 1;
  const placed = phrases.map((text) => {
    const start = at;
    const words = text.split(" ").map((word) => {
      const from = at;
      at += 0.5;
      return { id: id++, word, start: from, end: at };
    });
    const end = at;
    at += 1;
    return { start, end, words };
  });
  return { seconds: at, phrases: placed };
}

// Words 0-3 (start), 4-13, 14-23, 24-33.
const said = talk(
  "hola estamos grabando ya",
  "primero se corta la tela y despues se cose todo",
  "segundo se plancha y no se tira nunca la bolsa",
  "asi la usan y la guardan y compras otra igual",
);

const catalog: CameraCatalog = {
  clips: [
    { assetId: "a2", ref: "v2", seconds: 6 },
    { assetId: "f1", ref: "f1", seconds: null },
  ],
  moments: [
    {
      id: "v2.1",
      clip: "v2",
      from: 1,
      to: 4,
      shows: "Unas manos cortan tela",
      goesWith: ["cortar"],
      steady: true,
      focus: "left",
    },
    {
      id: "f1.1",
      clip: "f1",
      from: 0,
      to: 0,
      shows: "Una bolsa",
      goesWith: ["bolsa"],
      steady: true,
      focus: "sides",
    },
  ],
};

const answer = (over: Partial<CameraPlanAnswer> = {}): CameraPlanAnswer => ({
  idea: "Cómo se hace.",
  pieces: [
    { first: 4, last: 13, why: "El primer paso." },
    { first: 14, last: 23, why: "El segundo." },
    { first: 24, last: 33, why: "El cierre." },
  ],
  covers: [
    { first: 6, last: 8, moment: "v2.1", from: 1.5, link: "same", why: "Se corta." },
    { first: 20, last: 23, moment: "f1.1", from: 0, link: "same", why: "La bolsa." },
  ],
  spelling: [],
  removed: [],
  doubts: [],
  ...over,
});

const doc = (over: Partial<CameraPlanAnswer> = {}) =>
  cameraPlanDoc(answer(over), said, catalog, { assetId: "rec", request: null });
const problems = (over: Partial<CameraPlanAnswer> = {}) =>
  checkCameraPlan(doc(over), said, catalog);

describe("where an on-camera cut is made", () => {
  it("keeps the air of the pauses and adds the pieces up in whole frames", () => {
    const pieces = cutPieces(said, doc().pieces);
    const [first, second] = pieces;
    // The phrase goes from 4.0 to 9.0 s: 0.08 s before and 0.12 after.
    expect(first).toMatchObject({ from: 0, source: Math.round(3.92 * 30) });
    expect((first?.source ?? 0) + (first?.frames ?? 0)).toBe(Math.round(9.12 * 30));
    expect(second?.from).toBe(first?.frames);
    expect(cutSeconds(pieces)).toBeCloseTo(5.2 * 2 + 5.6, 1);
  });

  it("cuts between two words inside a phrase, and never goes past the recording", () => {
    const [piece] = cutPieces(said, [{ first: 6, last: 8 }]);
    expect(piece?.source).toBe(Math.round(5.02 * 30));
    expect((piece?.source ?? 0) + (piece?.frames ?? 0)).toBe(Math.round(6.56 * 30));
    const short = { ...said, seconds: 22 };
    const last = cutPieces(short, [{ first: 24, last: 33 }]).at(-1);
    expect((last?.source ?? 0) + (last?.frames ?? 0)).toBeLessThanOrEqual(22 * 30);
  });

  it("finds a word on the video's timeline, and none that went out", () => {
    const pieces = cutPieces(said, doc().pieces);
    expect(wordFrame(said, pieces, 6, "start")).toBe(Math.round(5 * 30) - Math.round(3.92 * 30));
    expect(wordFrame(said, pieces, 0, "start")).toBeNull();
  });

  it("shows each take over its words; one right after another, without going back", () => {
    const plan = doc({
      covers: [
        { first: 6, last: 6, moment: "v2.1", from: 1, link: "same", why: "" },
        { first: 8, last: 9, moment: "f1.1", from: 0, link: "same", why: "" },
      ],
    });
    const pieces = cutPieces(said, plan.pieces);
    const [a, b] = cutCovers(plan, said, pieces, catalog.clips);
    expect((a?.from ?? 0) + (a?.frames ?? 0)).toBe(b?.from);
  });

  it("never asks a take for more than it lasts", () => {
    const plan = doc({
      covers: [{ first: 4, last: 23, moment: "v2.1", from: 3.5, link: "same", why: "" }],
    });
    const [cover] = cutCovers(plan, said, cutPieces(said, plan.pieces), catalog.clips);
    expect(cover?.clipFrom).toBeGreaterThanOrEqual(0);
    expect((cover?.clipFrom ?? 0) + (cover?.frames ?? 0) / 30).toBeLessThanOrEqual(6);
  });
});

describe("the checks of an on-camera cut", () => {
  it("accepts a good one", () => {
    expect(problems()).toEqual([]);
    expect(cameraPlanDocSchema.safeParse(doc()).success).toBe(true);
  });

  it("refuses a piece across two phrases, of words that do not exist, or backwards", () => {
    for (const range of [
      { first: 10, last: 16 },
      { first: 24, last: 90 },
      { first: 8, last: 5 },
    ]) {
      const found = problems({ pieces: [{ ...range, why: "" }], covers: [] });
      expect(found).toHaveLength(1);
      expect(found[0]?.cover).toBeNull();
    }
  });

  it("refuses to repeat words or to move phrases from their place", () => {
    const swapped = [
      { first: 14, last: 23, why: "" },
      { first: 4, last: 13, why: "" },
    ];
    expect(problems({ pieces: swapped, covers: [] })[0]?.message).toContain("orden");
    const twice = [
      { first: 4, last: 13, why: "" },
      { first: 10, last: 13, why: "" },
    ];
    expect(problems({ pieces: twice, covers: [] })[0]?.message).toContain("repite");
  });

  it("refuses a video shorter than 10 s or longer than 90", () => {
    const short = problems({ pieces: [{ first: 4, last: 13, why: "" }], covers: [] });
    expect(short[0]?.message).toContain("entre 10 y 90");
    const long = talk(Array.from({ length: 200 }, () => "bla").join(" "));
    const plan = cameraPlanDoc(
      answer({ pieces: [{ first: 0, last: 199, why: "" }], covers: [] }),
      long,
      catalog,
      { assetId: "rec", request: null },
    );
    expect(checkCameraPlan(plan, long, catalog)[0]?.message).toContain("entre 10 y 90");
  });

  it("marks only the takes that fail, so the talk can be kept without them", () => {
    const plan = doc({
      covers: [
        { first: 0, last: 2, moment: "v2.1", from: 1, link: "same", why: "Sacada." },
        { first: 6, last: 8, moment: "v2.1", from: 1, link: "same", why: "Bien." },
        { first: 7, last: 9, moment: "f1.1", from: 0, link: "same", why: "Pisada." },
        { first: 20, last: 23, moment: "v9.1", from: 0, link: "same", why: "No existe." },
      ],
    });
    const found = checkCameraPlan(plan, said, catalog);
    expect(found.map((p) => p.cover)).toEqual([0, 2, 3]);
    const kept = withoutBadCovers(plan, found);
    expect(kept?.covers.map((c) => c.why)).toEqual(["Bien."]);
    if (kept) expect(checkCameraPlan(kept, said, catalog)).toEqual([]);
    expect(withoutBadCovers(plan, [{ message: "x", cover: null }])).toBeNull();
  });

  it("refuses a take that is hardly seen", () => {
    const found = problems({
      covers: [
        { first: 6, last: 6, moment: "v2.1", from: 1, link: "same", why: "" },
        { first: 7, last: 9, moment: "f1.1", from: 0, link: "same", why: "" },
      ],
    });
    expect(found).toMatchObject([{ cover: 0 }]);
    expect(found[0]?.message).toContain("0.5 s");
  });
});

describe("the AI's answer as a document", () => {
  it("fixes accents and signs, and turns another word into a doubt", () => {
    const plan = doc({
      spelling: [
        { id: 4, word: "Primero" },
        { id: 31, word: "comprás" },
        { id: 17, word: "tiza," },
        // One off: «bolsa» is 23.
        { id: 22, word: "bolsa." },
        { id: 0, word: "Hola" },
      ],
    });
    expect(plan.spelling).toEqual([
      { id: 4, word: "Primero" },
      { id: 31, word: "comprás" },
      { id: 23, word: "bolsa." },
    ]);
    expect(plan.doubts).toEqual(["Se oyó «y» y podría ser «tiza»."]);
  });

  it("joins two pieces that follow each other inside a phrase, not across a pause", () => {
    const plan = doc({
      pieces: [
        { first: 4, last: 8, why: "a" },
        { first: 9, last: 13, why: "b" },
        { first: 14, last: 23, why: "c" },
      ],
    });
    expect(plan.pieces.map((p) => [p.first, p.last])).toEqual([
      [4, 13],
      [14, 23],
    ]);
  });

  it("starts each take inside the moment it was chosen for", () => {
    const at = (from: number) =>
      doc({ covers: [{ first: 6, last: 8, moment: "v2.1", from, link: "same", why: "" }] })
        .covers[0];
    expect(at(0)).toMatchObject({ from: 1, asset: "v2", focus: "left" });
    expect(at(9)?.from).toBe(3.5);
  });

  it("goes back to the AI in the shape it answers with, without takes that are gone", () => {
    const saved = JSON.parse(
      cameraPlanJson(doc(), { ...catalog, moments: catalog.moments.slice(1) }),
    );
    expect(saved.covers).toEqual([answer().covers[1]]);
    expect(cameraTranscriptText(said).split("\n")[1]).toMatch(
      /^Tramo 2 \[4\.0-9\.0 s\]: 4:primero@4\.0/,
    );
  });
});

describe("the catalog of the takes", () => {
  const seen = (clip: string, from: number, to: number) => ({
    clip,
    from,
    to,
    shows: "Algo",
    goesWith: [],
    steady: true,
    focus: "center" as const,
  });

  it("looks once at each take: adds the new ones and forgets the deleted", () => {
    const clips = [
      { assetId: "f1", ref: "f1", seconds: null },
      { assetId: "a3", ref: "v3", seconds: 5 },
    ];
    expect(uncataloguedClips(catalog, clips).map((c) => c.ref)).toEqual(["v3"]);
    const merged = mergeCatalog(catalog, clips, { moments: [seen("v3", 0, 9), seen("v2", 0, 2)] });
    expect(merged.moments.map((m) => [m.id, m.to])).toEqual([
      ["f1.1", 0],
      ["v3.1", 5],
    ]);
    expect(uncataloguedClips(merged, clips)).toEqual([]);
  });

  it("looks again at a name that now belongs to another file", () => {
    const clips = [{ assetId: "other", ref: "v2", seconds: 5 }];
    expect(uncataloguedClips(catalog, clips)).toHaveLength(1);
    const merged = mergeCatalog(catalog, clips, {
      moments: [seen("v2", 1, 1.2), seen("v2", 0, 2)],
    });
    expect(merged.moments).toMatchObject([{ id: "v2.1", from: 0, to: 2 }]);
  });
});

describe("what the on-camera composition gets", () => {
  const asset = (id: string, ref: string, kind: "video" | "photo") => ({
    id,
    ref,
    kind,
    preparedFile: `edits/e1/prepared/${ref}.${kind === "video" ? "mp4" : "jpg"}`,
    width: 1920,
    height: 1080,
    seconds: kind === "video" ? 30 : null,
    preparedAt: new Date(),
    problem: null,
  });
  const assets = [
    asset("rec", "v1", "video"),
    asset("a2", "v2", "video"),
    asset("f1", "f1", "photo"),
  ];
  const build = (copies: "editor" | "render", over = assets) =>
    cameraVideoProps({
      edit: { id: "e1", format: "9x16" },
      plan: doc(),
      transcript: said,
      assets: over,
      copies,
      base: "",
    });

  it("plays the light copies in the panel and the good ones in the render, with the same times", () => {
    const [editor, render] = [build("editor"), build("render")];
    expect(render?.person.src).toBe("prepared/v1.mp4");
    expect(editor?.person.src).not.toBe(render?.person.src);
    expect(editor?.pieces).toEqual(render?.pieces);
    expect(render?.covers).toMatchObject([
      { src: "prepared/v2.mp4", kind: "video", source: 45, framing: "cover", x: 0.15 },
      { src: "prepared/f1.jpg", kind: "photo", source: 0, framing: "fit" },
    ]);
  });

  it("leaves out a take that is gone, and has nothing to show without the recording", () => {
    expect(build("editor", assets.slice(0, 2))?.covers).toHaveLength(1);
    expect(build("editor", assets.slice(1))).toBeNull();
  });
});
