import { describe, expect, it } from "vitest";
import { captionGroups } from "../edits/voice";
import type { Transcript } from "../transcript";
import { cutCovers, cutPieces, cutSeconds, wordFrame } from "./cut";
import {
  addSign,
  addStep,
  cameraCaptionsOf,
  cameraCaptionWords,
  phraseRange,
  removeCompare,
  removeCovers,
  removeMark,
  removeSign,
  removeStep,
  setBeat,
  setCameraSound,
  setCameraText,
  setCardPhoto,
  setCardText,
  setCompare,
  setCover,
  setMark,
  setMarkBox,
  setSignText,
  setSilence,
  setStepText,
  setVersus,
  setWordsKept,
  spelledWord,
  spellWord,
  tidyCameraTexts,
  toggleStrong,
} from "./edit";
import { faceOnTrack, smoothTrack, usableTrack } from "./face-track";
import { coverDrift, markBoxOf, markInFrame, pointInTake, undrift } from "./mark";
import {
  type CameraCatalog,
  type CameraPlanAnswer,
  cameraPlanDoc,
  cameraPlanDocSchema,
  checkCameraOrders,
  checkCameraPlan,
  checkCameraTexts,
  mergeCatalog,
  signParts,
  strongWords,
  uncataloguedClips,
  withoutBadParts,
} from "./plan";
import { cameraPlanJson, cameraTranscriptText } from "./prompts";
import {
  type CameraPerson,
  type CameraVideoPropsInput,
  cameraVideoFrames,
  cameraVideoProps,
  faceAt,
  withCameraSound,
} from "./props";
import {
  CAMERA_FAR,
  CAMERA_HOLD,
  CAMERA_NEAR,
  cameraShots,
  coverEntrances,
  DEFAULT_FACE,
  faceInFrame,
  faceInVideo,
  personMove,
  zoomAt,
} from "./shots";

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
  strong: [],
  hook: "",
  signs: [],
  big: [],
  steps: [],
  compare: null,
  mark: null,
  panel: null,
  demos: [],
  asks: [],
  openings: [],
  closing: "",
  logoAt: null,
  look: null,
  music: { beatAt: 14, silence: null },
  camera: null,
  effects: null,
  labels: [],
  graphics: [],
  orders: [],
  color: null,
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
    const kept = withoutBadParts(plan, found);
    expect(kept?.covers.map((c) => c.why)).toEqual(["Bien."]);
    if (kept) expect(checkCameraPlan(kept, said, catalog)).toEqual([]);
    expect(withoutBadParts(plan, [{ message: "x", cover: null }])).toBeNull();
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
      brand: { accent: null, font: null },
      brandLogo: null,
      copies,
      base: "",
    });

  it("plays the light copies in the panel and the good ones in the render, with the same times", () => {
    const [editor, render] = [build("editor"), build("render")];
    expect(render?.people[0]?.src).toBe("prepared/v1.mp4");
    expect(editor?.people[0]?.src).not.toBe(render?.people[0]?.src);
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

  it("puts the texts on the timeline: the hook first, each sign on its word, the card after the talk", () => {
    const over = doc({
      hook: "Así se hace",
      signs: [
        { at: 4, text: "1. Se corta" },
        { at: 14, text: "2. Se plancha" },
      ],
      closing: "No se tira nunca",
    });
    const plan = { ...over, closingOver: false };
    const props = (
      brandLogo: string | null,
      files: readonly CameraVideoPropsInput["assets"][number][] = assets,
    ) =>
      cameraVideoProps({
        edit: { id: "e1", format: "9x16" },
        plan,
        transcript: said,
        assets: files,
        brand: { accent: null, font: null },
        brandLogo,
        copies: "render",
        base: "",
      });
    const withBrand = props("brand/logo.png");
    // A new cut ends over the person, with no more frames than the talk (ADR 0054).
    expect(over.closingOver).toBe(true);
    const pieces = cutPieces(said, plan.pieces);
    const talkFrames = pieces.reduce((sum, p) => sum + p.frames, 0);
    expect(withBrand?.hook).toEqual({ text: "Así se hace", frames: 72 });
    expect(withBrand?.signs).toEqual([
      {
        text: "1. Se corta",
        from: wordFrame(said, pieces, 4, "start"),
        frames: 69,
        top: expect.any(Number),
      },
      {
        text: "2. Se plancha",
        from: wordFrame(said, pieces, 14, "start"),
        frames: 69,
        top: expect.any(Number),
      },
    ]);
    expect(withBrand?.closing).toEqual({
      from: talkFrames,
      frames: 81,
      text: "No se tira nunca",
      logo: "brand/logo.png",
    });
    expect(withBrand && cameraVideoFrames(withBrand)).toBe(talkFrames + 81);
    // A logo uploaded to the edit wins over the brand's.
    const logo = {
      ...asset("l1", "l1", "photo"),
      kind: "logo" as const,
      preparedFile: "edits/e1/prepared/l1.png",
    };
    expect(props("brand/logo.png", [...assets, logo])?.closing?.logo).toBe("prepared/l1.png");
    // Without texts, nothing over the video and no card.
    const bare = build("render");
    expect([bare?.hook, bare?.closing, bare?.signs]).toEqual([null, null, []]);
    expect(bare && cameraVideoFrames(bare)).toBe(talkFrames);
  });
});

describe("the strong word of a phrase", () => {
  it("keeps one per phrase, of words that stayed, in order", () => {
    // 2 is in the chat that went out; 9 and 11 share a phrase; 30 stays.
    const plan = doc({ strong: [30, 11, 9, 2, 9] });
    expect(plan.strong).toEqual([9, 30]);
    expect([...strongWords({ ...plan, strong: [40, 30] }, said)]).toEqual([30]);
  });

  it("reads a cut made before C3, without strong words", () => {
    const { strong: _strong, ...old } = doc();
    expect(cameraPlanDocSchema.parse(old).strong).toBeUndefined();
    expect([...strongWords(old, said)]).toEqual([]);
  });

  it("goes back to the AI with the strong words it chose", () => {
    expect(JSON.parse(cameraPlanJson(doc({ strong: [9] }), catalog)).strong).toEqual([9]);
  });
});

describe("changing an on-camera cut from its text", () => {
  const base = doc({ strong: [9, 20] });
  const change = (first: number, last: number, keep: boolean, plan = base) => {
    const result = setWordsKept(plan, said, { first, last }, keep);
    if (!result.ok) throw new Error(result.message);
    return result;
  };

  it("takes out words in the middle of a phrase and splits it in two pieces", () => {
    const { plan } = change(8, 9, false);
    expect(plan.pieces.map((p) => [p.first, p.last])).toEqual([
      [4, 7],
      [10, 13],
      [14, 23],
      [24, 33],
    ]);
    // Both halves keep the AI's reason; the strong word went out with its words.
    expect(plan.pieces[1]?.why).toBe("El primer paso.");
    expect(plan.strong).toEqual([20]);
    expect(checkCameraPlan(plan, said, catalog)).toEqual([]);
  });

  it("brings back a phrase that went out, always in the order it was said", () => {
    const range = phraseRange(said, 2);
    expect(range).toEqual({ first: 0, last: 3 });
    const { plan } = change(range?.first ?? 0, range?.last ?? 0, true);
    expect(plan.pieces.map((p) => [p.first, p.last, p.why])).toEqual([
      [0, 3, ""],
      [4, 13, "El primer paso."],
      [14, 23, "El segundo."],
      [24, 33, "El cierre."],
    ]);
  });

  it("joins again what was split, whichever way the range was selected", () => {
    const split = change(8, 9, false).plan;
    expect(change(9, 8, true, split).plan.pieces).toEqual(base.pieces);
  });

  it("takes out the takes over words that went out, and says how many", () => {
    const result = change(20, 23, false);
    expect(result.droppedCovers).toBe(1);
    expect(result.plan.covers.map((c) => c.moment)).toEqual(["v2.1"]);
  });

  it("never leaves the video without words", () => {
    expect(setWordsKept(base, said, { first: 0, last: 33 }, false)).toMatchObject({ ok: false });
  });

  it("writes a word another way only in the captions, and goes back to what was heard", () => {
    const fixed = spellWord(base, said, 5, "  se   corta ");
    expect(spelledWord(fixed, said, 5)).toBe("se corta");
    expect(spelledWord(spellWord(fixed, said, 5, ""), said, 5)).toBe("se");
    expect(spellWord(fixed, said, 5, "se").spelling).toEqual([]);
    expect(spellWord(base, said, 99, "nada")).toBe(base);
  });

  it("marks one strong word per phrase, and unmarks it", () => {
    const moved = toggleStrong(base, said, 11);
    expect(moved.strong).toEqual([11, 20]);
    expect(toggleStrong(moved, said, 11).strong).toEqual([20]);
    // A word that went out cannot be strong.
    expect(toggleStrong(base, said, 2)).toBe(base);
  });
});

describe("the captions of an on-camera video", () => {
  const plan = spellWord(doc({ strong: [9] }), said, 4, "Primero,");
  const pieces = cutPieces(said, plan.pieces);
  const words = cameraCaptionWords(plan, said, pieces);

  it("shows the words that stayed, as written, at their time in the video", () => {
    expect(words).toHaveLength(30);
    expect(words[0]).toMatchObject({ id: 4, word: "Primero,", part: 0, strong: false });
    // The second piece starts after the first one's 5,2 s, cut 0,08 s before its phrase.
    const second = words.find((w) => w.id === 14);
    expect(second?.part).toBe(1);
    expect(second?.start).toBeCloseTo(pieces[1] ? pieces[1].from / 30 + 0.08 : 0, 1);
  });

  it("puts the strong word alone, and never joins two pieces in a group", () => {
    const groups = captionGroups(words).map((g) => g.words.map((w) => w.id));
    expect(groups).toContainEqual([9]);
    expect(groups.some((g) => g.includes(13) && g.includes(14))).toBe(false);
  });

  it("are on by default: the voice is the recording", () => {
    expect(cameraCaptionsOf({}, "9x16")).toEqual({ show: true, y: 0.72, size: "medium" });
    expect(
      cameraCaptionsOf({ captions: { show: false, y: 0.3, size: "large" } }, "16x9").show,
    ).toBe(false);
  });
});

describe("the camera on the person", () => {
  const plan = doc({ strong: [9, 30] });
  const pieces = cutPieces(said, plan.pieces);

  it("goes closer and farther on the cuts, and in on a strong word", () => {
    const bare = cameraShots(doc({ strong: [] }), said, pieces, []);
    expect(bare.map((s) => [s.at, s.zoom])).toEqual(
      pieces.map((p, i) => [p.from, i % 2 ? CAMERA_NEAR : CAMERA_FAR]),
    );
    const shots = cameraShots(plan, said, pieces, []);
    const moves = shots.filter((s) => s.soft);
    // The other strong word comes right after a cut that already moved.
    expect(moves.map((s) => s.at)).toEqual([wordFrame(said, pieces, 9, "start")]);
    expect(moves[0]?.zoom).toBeCloseTo(CAMERA_FAR + 0.22);
  });

  it("leaves time between one move and the next: a cut right after only hides its jump (ADR 0053)", () => {
    // A cut every second, as in a talk with many pauses taken out.
    const quick = Array.from({ length: 12 }, (_, i) => ({
      first: i,
      last: i,
      from: i * 30,
      frames: 30,
      source: i * 60,
    }));
    const shots = cameraShots(doc({ strong: [] }), said, quick, []);
    const noticed = shots.filter((s, i) => Math.abs(s.zoom - (shots[i - 1]?.zoom ?? 0)) > 0.25);
    for (const [i, shot] of noticed.slice(2).entries()) {
      expect(shot.at - (noticed[i + 1]?.at ?? 0)).toBeGreaterThanOrEqual(CAMERA_HOLD);
    }
    expect(shots.every((s, i) => i === 0 || s.zoom !== shots[i - 1]?.zoom)).toBe(true);
  });

  it("does not bring closer a face that already is, and never shows an edge for it", () => {
    const zoom = (h: number) =>
      Math.max(...cameraShots(plan, said, pieces, [], "lively", () => h).map((s) => s.zoom));
    expect(zoom(0.12)).toBeGreaterThan(CAMERA_FAR);
    expect(zoom(0.3)).toBeCloseTo(0.38 / 0.3);
    expect(zoom(0.6)).toBe(1);
  });

  it("follows the face where it is on each second, softly, unless the operator marked it", () => {
    const track = Array.from({ length: 81 }, (_, i) => ({
      at: i / 4,
      x: i < 40 ? 0.5 : 0.8,
      y: 0.4,
      h: 0.2,
    }));
    expect(faceOnTrack(track, 5)?.x).toBe(0.5);
    expect(faceOnTrack(track, 9.875)?.x).toBeCloseTo(0.65);
    expect(faceOnTrack(track, 99)?.x).toBe(0.8);
    expect(faceOnTrack([], 1)).toBeNull();
    const soft = smoothTrack(track);
    const steps = soft.slice(1).map((s, i) => Math.abs(s.x - (soft[i]?.x ?? 0)));
    expect(Math.max(...steps)).toBeLessThan(0.08);
    expect(usableTrack(track, 100)).toHaveLength(81);
    expect(usableTrack(track.slice(0, 20), 100)).toBeNull();

    const props = {
      people: [{ face: { x: 0.5, y: 0.38 }, track } as CameraPerson],
      pieces: [
        { from: 0, frames: 60, source: 60, person: 0 },
        { from: 60, frames: 60, source: 450, person: 0 },
      ],
    };
    expect(faceAt(props, 30)?.x).toBe(0.5);
    expect(faceAt(props, 60)?.x).toBe(0.8);
    const marked = [{ face: { x: 0.3, y: 0.3 } } as CameraPerson];
    expect(faceAt({ ...props, people: marked }, 60)).toEqual({ x: 0.3, y: 0.3 });
  });

  it("does not move in on a strong word under a take, or right at the start of a piece", () => {
    const at = wordFrame(said, pieces, 9, "start") ?? 0;
    expect(
      cameraShots(plan, said, pieces, [{ from: at - 2, frames: 10 }]).some((s) => s.at === at),
    ).toBe(false);
    const early = doc({ strong: [24] });
    expect(cameraShots(early, said, cutPieces(said, early.pieces), []).some((s) => s.soft)).toBe(
      false,
    );
  });

  it("gets there on a cut, moves there on a strong word, and drifts slowly", () => {
    const shots = [
      { at: 0, zoom: 1.35, soft: false },
      { at: 30, zoom: 1.57, soft: true },
    ];
    expect(zoomAt(shots, 0, 0)).toBeCloseTo(1.35);
    expect(zoomAt(shots, 30, 0)).toBeCloseTo(1.35);
    expect(zoomAt(shots, 30, 1)).toBeCloseTo(1.57);
    expect(zoomAt(shots, 60, 1)).toBeGreaterThan(1.57);
    expect(zoomAt([], 10, 1)).toBe(1);
  });

  it("finds the face in the frame and back, for a recording cropped in the middle", () => {
    const frame = { width: 1080, height: 1920 };
    const same = faceInFrame(DEFAULT_FACE, { width: 720, height: 1280 }, frame);
    expect(same?.x).toBeCloseTo(DEFAULT_FACE.x);
    expect(same?.y).toBeCloseTo(DEFAULT_FACE.y);
    // A horizontal recording in a vertical video: only its middle is seen.
    const wide = { width: 1920, height: 1080 };
    const inFrame = faceInFrame({ x: 0.5, y: 0.4 }, wide, frame);
    expect(inFrame?.x).toBeCloseTo(0.5);
    expect(faceInVideo(inFrame ?? DEFAULT_FACE, wide, frame).y).toBeCloseTo(0.4);
    expect(faceInFrame(DEFAULT_FACE, { width: 0, height: 0 }, frame)).toBeNull();
  });

  it("keeps the face on its line and never shows an edge", () => {
    const frame = { width: 1080, height: 1920 };
    const move = personMove({ x: 0.5, y: 0.38 }, 1.5, frame);
    expect(move.x).toBeCloseTo(540 - 0.5 * 1080 * 1.5);
    // A face at the very top cannot be brought down past the edge.
    expect(personMove({ x: 0.5, y: 0.02 }, 1.5, frame).y).toBe(0);
    expect(personMove({ x: 0.99, y: 0.5 }, 1.5, frame).x).toBeCloseTo(1080 * (1 - 1.5));
  });
});

describe("how the takes come in", () => {
  it("from the side after the person, a zoom after another take, a flash on a jump in the same one", () => {
    expect(
      coverEntrances([
        { from: 0, frames: 30, asset: "v2", clipFrom: 0 },
        { from: 30, frames: 30, asset: "v3", clipFrom: 4 },
        { from: 70, frames: 30, asset: "v3", clipFrom: 12 },
        { from: 200, frames: 30, asset: "v3", clipFrom: 0 },
      ]),
    ).toEqual(["whip", "zoom", "flash", "whip"]);
  });

  it("goes on without anything when the next moment is where the take was", () => {
    expect(
      coverEntrances([
        { from: 0, frames: 45, asset: "v2", clipFrom: 2 },
        { from: 45, frames: 30, asset: "v2", clipFrom: 3.6 },
      ]),
    ).toEqual(["whip", "none"]);
  });
});

describe("putting a take by hand", () => {
  const base = doc();

  it("puts a moment over the words chosen, instead of the take that was there", () => {
    const result = setCover(base, catalog, { first: 9, last: 7 }, "f1.1");
    if (!result.ok) throw new Error(result.message);
    expect(result.droppedCovers).toBe(1);
    expect(result.plan.covers.map((c) => [c.first, c.last, c.asset, c.why])).toEqual([
      [7, 9, "f1", "Elegida a mano."],
      [20, 23, "f1", "La bolsa."],
    ]);
    expect(checkCameraPlan(result.plan, said, catalog)).toEqual([]);
  });

  it("refuses words that are not in the video, or a moment that is gone", () => {
    expect(setCover(base, catalog, { first: 1, last: 5 }, "v2.1")).toMatchObject({ ok: false });
    expect(setCover(base, catalog, { first: 5, last: 6 }, "v9.1")).toMatchObject({ ok: false });
  });

  it("takes out the takes over the words chosen", () => {
    expect(removeCovers(base, { first: 22, last: 21 }).covers.map((c) => c.moment)).toEqual([
      "v2.1",
    ]);
    expect(removeCovers(base, { first: 12, last: 13 })).toBe(base);
  });
});

describe("the texts over the video", () => {
  it("refuses a piece of a sentence as the text at the start or the end card (ADR 0053)", () => {
    const wrong = (closing: string) =>
      checkCameraTexts(doc({ closing }), said).filter((p) => p.text === "closing").length;
    expect(wrong("Que sea un poco creativo")).toBe(1);
    expect(wrong("Un editor con")).toBe(1);
    expect(wrong("Un editor con inteligencia artificial")).toBe(0);
    expect(wrong("¿Qué estás esperando?")).toBe(0);
    expect(wrong("Porqué elegirnos")).toBe(0);
  });

  const counted = () =>
    doc({
      hook: "Así se hace una bolsa",
      signs: [
        { at: 14, text: "2. Se plancha" },
        { at: 4, text: "1. Se corta" },
      ],
      closing: "No se tira nunca",
    });

  it("keeps what the AI wrote, the signs in order, and an empty text as none", () => {
    const plan = counted();
    expect(plan.hook).toBe("Así se hace una bolsa");
    expect(plan.signs?.map((s) => s.at)).toEqual([4, 14]);
    expect(doc().hook).toBeNull();
    expect(doc().closing).toBeNull();
    expect(checkCameraTexts(plan, said)).toEqual([]);
  });

  it("splits a sign into its number and what it says", () => {
    expect(signParts("2. Las costuras")).toEqual({ number: "2", label: "Las costuras" });
    expect(signParts("3) Teñido")).toEqual({ number: "3", label: "Teñido" });
    expect(signParts("Las costuras")).toEqual({ number: null, label: "Las costuras" });
  });

  it("drops a number that was not said, a sign over a word that left, or one out of order", () => {
    const plan = doc({
      pieces: [
        { first: 4, last: 13, why: "" },
        { first: 14, last: 23, why: "" },
      ],
      hook: "3 pasos para tu bolsa",
      signs: [
        { at: 5, text: "1. Se corta" },
        { at: 30, text: "2. La usan" },
        { at: 15, text: "2. Cuesta 500" },
      ],
      closing: "Nunca se tira",
    });
    const found = checkCameraTexts(plan, said);
    expect(found.map((p) => p.text ?? p.sign)).toEqual(["hook", 1, 2]);
    const kept = withoutBadParts(plan, found);
    expect(kept?.hook).toBeNull();
    expect(kept?.closing).toBe("Nunca se tira");
    expect(kept?.signs?.map((s) => s.text)).toEqual(["1. Se corta"]);
  });

  it("finds a number that was said, in words or digits", () => {
    const counting = talk("son tres cosas", "y cuesta 500 pesos");
    const plan = {
      pieces: [
        { first: 0, last: 2, why: "" },
        { first: 3, last: 6, why: "" },
      ],
      covers: [],
      hook: "Las 3 cosas",
      signs: [],
      closing: "Cuesta 500",
    };
    expect(checkCameraTexts(plan, counting)).toEqual([]);
    expect(checkCameraTexts({ ...plan, hook: "Las 4 cosas" }, counting)).toHaveLength(1);
    // «una» in a text is an article; a «1» is found in a «una» that was said.
    expect(checkCameraTexts({ ...plan, hook: "Una de tres" }, counting)).toEqual([]);
  });

  it("puts, changes and takes out signs and texts by hand", () => {
    let plan = addSign(doc(), 14, "  Se   plancha  ");
    expect(plan.signs).toEqual([{ at: 14, text: "Se plancha" }]);
    expect(addSign(plan, 2, "Hola")).toBe(plan);
    plan = setSignText(plan, 14, "2. Se plancha ");
    expect(plan.signs?.[0]?.text).toBe("2. Se plancha ");
    expect(tidyCameraTexts(plan).signs?.[0]?.text).toBe("2. Se plancha");
    expect(setSignText(plan, 14, " ").signs).toEqual([]);
    expect(removeSign(plan, 14).signs).toEqual([]);
    plan = setCameraText(plan, "hook", "Mirá esto ");
    expect(tidyCameraTexts(plan).hook).toBe("Mirá esto");
    expect(setCameraText(plan, "hook", "  ").hook).toBeNull();
    expect(cameraPlanDocSchema.safeParse(tidyCameraTexts(plan)).success).toBe(true);
  });

  it("takes a sign out with its word", () => {
    const plan = addSign(doc(), 14, "Se plancha");
    const result = setWordsKept(plan, said, { first: 14, last: 23 }, false);
    expect(result.ok && result.plan.signs).toEqual([]);
  });
});

describe("the sound of the cut", () => {
  it("keeps where the AI brings the rhythm in and the silence, if their words stayed", () => {
    expect(doc({ music: { beatAt: 14, silence: { first: 30, last: 33 } } }).sound).toMatchObject({
      beatAt: 14,
      silence: { first: 30, last: 33 },
      music: true,
      effects: true,
      takes: true,
    });
    expect(doc({ music: { beatAt: 2, silence: { first: 2, last: 5 } } }).sound).toMatchObject({
      beatAt: null,
      silence: null,
    });
    expect(JSON.parse(cameraPlanJson(doc(), catalog)).music).toEqual({
      beatAt: 14,
      silence: null,
    });
  });

  it("changes the beat, the silence and the settings by hand, only over words that stayed", () => {
    const plan = doc();
    expect(setBeat(plan, 20).sound?.beatAt).toBe(20);
    expect(setBeat(plan, 1)).toBe(plan);
    expect(setSilence(plan, { first: 33, last: 30 }).sound?.silence).toEqual({
      first: 30,
      last: 33,
    });
    expect(setSilence(plan, { first: 2, last: 5 })).toBe(plan);
    expect(setCameraSound(plan, { volume: 0.2 }).sound).toMatchObject({ volume: 0.2, music: true });
  });

  it("plays the uploaded music instead of the code's, and the files the code made", () => {
    const asset = (id: string, ref: string, kind: "video" | "music") => ({
      id,
      ref,
      kind,
      preparedFile: `edits/e1/prepared/${ref}.${kind === "video" ? "mp4" : "m4a"}`,
      width: kind === "video" ? 1080 : null,
      height: kind === "video" ? 1920 : null,
      seconds: 30,
      preparedAt: new Date(),
      problem: null,
    });
    const props = (assets: CameraVideoPropsInput["assets"], plan = doc()) =>
      cameraVideoProps({
        edit: { id: "e1", format: "9x16" },
        plan,
        transcript: said,
        assets,
        brand: { accent: null, font: null },
        brandLogo: null,
        copies: "render",
        base: "",
      });
    const own = props([asset("rec", "v1", "video")]);
    expect(own?.sound.music).toEqual({ src: null, volume: 0.5, uploaded: false });
    expect(own?.sound.make.music).not.toBeNull();
    expect(own?.sound.takes).toBeGreaterThan(0);
    const made = own && withCameraSound(own, { music: "sound/music.wav", effects: "sound/fx.wav" });
    expect([made?.sound.music?.src, made?.sound.effects]).toEqual([
      "sound/music.wav",
      "sound/fx.wav",
    ]);

    const theirs = props([asset("rec", "v1", "video"), asset("m1", "m1", "music")]);
    expect(theirs?.sound.music).toEqual({ src: "prepared/m1.m4a", volume: 0.5, uploaded: true });
    expect(theirs?.sound.make.music).toBeNull();
    const kept = theirs && withCameraSound(theirs, { music: "sound/music.wav", effects: null });
    expect(kept?.sound.music?.src).toBe("prepared/m1.m4a");

    const quiet = props(
      [asset("rec", "v1", "video")],
      setCameraSound(doc(), { music: false, effects: false, takes: false }),
    );
    expect([quiet?.sound.music, quiet?.sound.make.effects, quiet?.sound.takes]).toEqual([
      null,
      null,
      0,
    ]);
  });
});

describe("the steps ticked as they are named (C6a)", () => {
  // «se corta», «se cose», «se plancha», «no se tira»: words 6, 12, 16 and 21.
  const listed = (over: Partial<CameraPlanAnswer> = {}) =>
    doc({
      steps: [
        { at: 16, text: "Plancha" },
        { at: 6, text: "Corte" },
        { at: 12, text: "Costura" },
      ],
      ...over,
    });

  it("keeps the AI's list in the order it is said, and a cut without one has none", () => {
    expect(listed().steps?.map((s) => s.at)).toEqual([6, 12, 16]);
    expect(checkCameraTexts(listed(), said)).toEqual([]);
    expect(doc().steps).toEqual([]);
    const old = cameraPlanDocSchema.parse({ ...doc(), steps: undefined });
    expect(old.steps).toBeUndefined();
  });

  it("goes back to the AI with the steps it chose", () => {
    expect(JSON.parse(cameraPlanJson(listed(), catalog)).steps).toEqual([
      { at: 6, text: "Corte" },
      { at: 12, text: "Costura" },
      { at: 16, text: "Plancha" },
    ]);
  });

  it("drops the whole list if it is too short, over a word that left, says a number or the same word twice", () => {
    const short = listed({
      steps: [
        { at: 6, text: "Corte" },
        { at: 12, text: "Costura" },
      ],
    });
    const gone = listed({
      pieces: [
        { first: 4, last: 13, why: "" },
        { first: 24, last: 33, why: "" },
      ],
    });
    const number = listed({
      steps: [
        { at: 6, text: "Corte" },
        { at: 12, text: "2 costuras" },
        { at: 16, text: "Plancha" },
      ],
    });
    const twice = listed({
      steps: [
        { at: 6, text: "Corte" },
        { at: 6, text: "Tela" },
        { at: 16, text: "Plancha" },
      ],
    });
    for (const plan of [short, gone, number, twice]) {
      const found = checkCameraTexts(plan, said);
      expect(found.length).toBeGreaterThan(0);
      expect(found.every((p) => p.steps)).toBe(true);
      const kept = withoutBadParts(plan, found);
      expect(kept?.steps).toEqual([]);
      expect(kept?.pieces).toEqual(plan.pieces);
    }
  });

  it("never goes over the same words as the signs: the signs stay", () => {
    const both = listed({ signs: [{ at: 14, text: "2. Se plancha" }] });
    const found = checkCameraTexts(both, said);
    expect(found).toHaveLength(1);
    expect(found[0]?.message).toContain("carteles");
    const kept = withoutBadParts(both, found);
    expect(kept?.steps).toEqual([]);
    expect(kept?.signs).toHaveLength(1);
    // A sign before the list or after it is fine.
    expect(checkCameraTexts(listed({ signs: [{ at: 4, text: "Así se hace" }] }), said)).toEqual([]);
  });

  it("puts, changes and takes out steps by hand, and a step goes with its word", () => {
    let plan = addStep(doc(), 12, "  Costura  ");
    expect(plan.steps).toEqual([{ at: 12, text: "Costura" }]);
    plan = addStep(plan, 6, "Corte");
    expect(plan.steps?.map((s) => s.at)).toEqual([6, 12]);
    expect(addStep(plan, 2, "Hola")).toBe(plan);
    expect(addStep(plan, 12, "Cosido").steps?.map((s) => s.text)).toEqual(["Corte", "Cosido"]);
    plan = setStepText(plan, 12, "Cosido ");
    expect(tidyCameraTexts(plan).steps?.[1]?.text).toBe("Cosido");
    expect(setStepText(plan, 12, " ").steps?.map((s) => s.at)).toEqual([6]);
    expect(removeStep(plan, 6).steps?.map((s) => s.at)).toEqual([12]);
    const full = [16, 18, 20, 21].reduce((p, at) => addStep(p, at, "Paso"), plan);
    expect(full.steps).toHaveLength(6);
    expect(addStep(full, 25, "Otro")).toBe(full);
    const result = setWordsKept(plan, said, { first: 4, last: 8 }, false);
    expect(result.ok && result.plan.steps?.map((s) => s.at)).toEqual([12]);
    expect(cameraPlanDocSchema.safeParse(tidyCameraTexts(plan)).success).toBe(true);
  });

  it("puts the list on the timeline, and makes room for it: the hook and a sign before it leave", () => {
    const props = (plan: ReturnType<typeof doc>) =>
      cameraVideoProps({
        edit: { id: "e1", format: "9x16" },
        plan,
        transcript: said,
        assets: [
          {
            id: "rec",
            ref: "v1",
            kind: "video",
            preparedFile: "edits/e1/prepared/v1.mp4",
            width: 1920,
            height: 1080,
            seconds: 30,
            preparedAt: new Date(),
            problem: null,
          },
        ],
        brand: { accent: null, font: null },
        brandLogo: null,
        copies: "render",
        base: "",
      });
    const plan = listed({
      hook: "Así se hace",
      signs: [
        { at: 4, text: "Mirá" },
        { at: 14, text: "En el medio" },
        { at: 30, text: "Al final" },
      ],
    });
    const pieces = cutPieces(said, plan.pieces);
    const at = (id: number) => wordFrame(said, pieces, id, "start") ?? -1;
    const found = props(plan);
    expect(found?.steps).toEqual({
      from: at(6),
      frames: at(16) + 60 - at(6),
      items: [
        { text: "Corte", at: at(6) },
        { text: "Costura", at: at(12) },
        { text: "Plancha", at: at(16) },
      ],
    });
    // The hook leaves when the list comes; a sign while it is on screen is not drawn.
    expect(found?.hook?.frames).toBe(Math.min(72, at(6)));
    // A sign before it leaves when it comes.
    expect(found?.signs.map((s) => [s.text, s.from, s.frames])).toEqual([
      ["Mirá", at(4), at(6) - at(4)],
      ["Al final", at(30), 69],
    ]);
    // Without steps, the same as before.
    expect(props(doc({ hook: "Así se hace" }))?.steps).toBeNull();
    expect(props({ ...doc({ hook: "Así se hace" }), hookBehind: false })?.hook?.frames).toBe(72);
  });
});

describe("two things side by side (C6b)", () => {
  // «tela» (8) with «bolsa» (23), and the «≠» on «compras» (31).
  const compared = (over: Partial<CameraPlanAnswer> = {}) =>
    doc({
      compare: {
        a: { at: 8, text: "Esta", moment: "v2.1" },
        b: { at: 23, text: "Esta otra", moment: "f1.1" },
        versus: 31,
      },
      ...over,
    });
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
  const props = (plan: ReturnType<typeof doc>) =>
    cameraVideoProps({
      edit: { id: "e1", format: "9x16" },
      plan,
      transcript: said,
      assets: [asset("rec", "v1", "video"), asset("a2", "v2", "video"), asset("f1", "f1", "photo")],
      brand: { accent: null, font: null },
      brandLogo: null,
      copies: "render",
      base: "",
    });

  it("shows on each card the middle of the moment the AI chose, and goes back to it the same way", () => {
    const plan = compared();
    expect(plan.compare?.a.photo).toEqual({
      moment: "v2.1",
      asset: "v2",
      second: 2.5,
      focus: "left",
      shows: "Unas manos cortan tela",
    });
    expect(plan.compare?.b.photo?.asset).toBe("f1");
    expect(checkCameraTexts(plan, said)).toEqual([]);
    // A moment that is not in the catalog: a card without photo.
    const lost = compared({
      compare: {
        a: { at: 8, text: "Esta", moment: "v9.1" },
        b: { at: 23, text: "Otra", moment: null },
        versus: null,
      },
    });
    expect([lost.compare?.a.photo, lost.compare?.b.photo]).toEqual([null, null]);
    expect(JSON.parse(cameraPlanJson(plan, catalog)).compare).toEqual({
      a: { at: 8, text: "Esta", moment: "v2.1" },
      b: { at: 23, text: "Esta otra", moment: "f1.1" },
      versus: 31,
    });
    expect(doc().compare).toBeNull();
  });

  it("drops it whole if it is backwards, the «≠» comes early, a word left, or it says a number", () => {
    const card = (at: number, text = "Esta") => ({ at, text, moment: null });
    const bad = [
      compared({ compare: { a: card(23), b: card(8), versus: null } }),
      compared({ compare: { a: card(8), b: card(23), versus: 12 } }),
      compared({ compare: { a: card(8), b: card(29, "Las 3"), versus: null } }),
      compared({
        pieces: [
          { first: 4, last: 13, why: "" },
          { first: 24, last: 33, why: "" },
        ],
      }),
    ];
    for (const plan of bad) {
      const found = checkCameraTexts(plan, said);
      expect(found.length).toBeGreaterThan(0);
      expect(found.every((p) => p.compare)).toBe(true);
      const kept = withoutBadParts(plan, found);
      expect(kept?.compare).toBeNull();
      expect(kept?.pieces).toEqual(plan.pieces);
    }
  });

  it("never goes over the same words as the steps or the signs: they stay", () => {
    const overSign = compared({ signs: [{ at: 14, text: "2. Se plancha" }] });
    const overSteps = compared({
      steps: [
        { at: 26, text: "Uso" },
        { at: 29, text: "Guardado" },
        { at: 31, text: "Otra" },
      ],
    });
    for (const plan of [overSign, overSteps]) {
      const found = checkCameraTexts(plan, said);
      expect(found.map((p) => p.message.includes("se pisa"))).toEqual([true]);
      const kept = withoutBadParts(plan, found);
      expect(kept?.compare).toBeNull();
      expect([kept?.signs?.length, kept?.steps?.length]).toEqual([
        plan.signs?.length,
        plan.steps?.length,
      ]);
    }
    expect(checkCameraTexts(compared({ signs: [{ at: 4, text: "Mirá" }] }), said)).toEqual([]);
  });

  it("is made and changed by hand: the photo of the take over each word, the texts and the «≠»", () => {
    let plan = setCompare(doc(), catalog, {
      a: { at: 8, text: " Tela " },
      b: { at: 23, text: "Bolsa" },
    });
    expect(plan.compare).toMatchObject({
      a: { at: 8, text: "Tela", photo: { moment: "v2.1" } },
      b: { at: 23, text: "Bolsa", photo: { moment: "f1.1" } },
      versus: null,
    });
    // Words out of order, or out of the video: nothing.
    expect(setCompare(plan, catalog, { a: { at: 23, text: "" }, b: { at: 8, text: "" } })).toBe(
      plan,
    );
    expect(setCompare(plan, catalog, { a: { at: 2, text: "" }, b: { at: 8, text: "" } })).toBe(
      plan,
    );
    // Without a take over the word, no photo.
    expect(
      setCompare(plan, catalog, { a: { at: 12, text: "a" }, b: { at: 16, text: "b" } }).compare?.a
        .photo,
    ).toBeNull();
    plan = setCardText(plan, "b", "La de antes ");
    expect(tidyCameraTexts(plan).compare?.b.text).toBe("La de antes");
    expect(setCardText(plan, "a", "").compare?.a.text).toBe("");
    expect(setCardPhoto(plan, catalog, "a", "f1.1").compare?.a.photo?.asset).toBe("f1");
    expect(setCardPhoto(plan, catalog, "a", null).compare?.a.photo).toBeNull();
    expect(setCardPhoto(plan, catalog, "a", "v9.1")).toBe(plan);
    expect(setVersus(plan, 12)).toBe(plan);
    plan = setVersus(plan, 31);
    expect(plan.compare?.versus).toBe(31);
    expect(setVersus(plan, null).compare?.versus).toBeNull();
    expect(cameraPlanDocSchema.safeParse(tidyCameraTexts(plan)).success).toBe(true);
    // The «≠» goes with its word; the comparison, with the word of one of its things.
    const noVersus = setWordsKept(plan, said, { first: 30, last: 33 }, false);
    expect(noVersus.ok && noVersus.plan.compare?.versus).toBeNull();
    const gone = setWordsKept(plan, said, { first: 22, last: 23 }, false);
    expect(gone.ok && gone.plan.compare).toBeNull();
    expect(removeCompare(plan).compare).toBeNull();
  });

  it("puts the cards and the «≠» on the timeline, with the take stopped on its frame", () => {
    const plan = compared();
    const pieces = cutPieces(said, plan.pieces);
    const at = (id: number) => wordFrame(said, pieces, id, "start") ?? -1;
    expect(props(plan)?.compare).toEqual({
      from: at(8),
      frames: at(31) + 48 - at(8),
      cards: [
        {
          text: "Esta",
          at: at(8),
          image: { kind: "video", src: "prepared/v2.mp4", source: 75, x: 0.15, ratio: 1920 / 1080 },
        },
        {
          text: "Esta otra",
          at: at(23),
          image: { kind: "photo", src: "prepared/f1.jpg", source: 0, x: 0.5, ratio: 1920 / 1080 },
        },
      ],
      versusAt: at(31),
    });
  });

  it("shares the place: the steps leave when the cards come, and a sign under them is not drawn", () => {
    const plan = compared({
      hook: "Mirá esto",
      compare: {
        a: { at: 24, text: "Esta", moment: null },
        b: { at: 29, text: "Esta otra", moment: null },
        versus: null,
      },
      steps: [
        { at: 6, text: "Corte" },
        { at: 12, text: "Costura" },
        { at: 22, text: "Bolsa" },
      ],
      signs: [{ at: 26, text: "Ojo" }],
    });
    const pieces = cutPieces(said, plan.pieces);
    const at = (id: number) => wordFrame(said, pieces, id, "start") ?? -1;
    const found = props({ ...plan, hookBehind: false });
    expect(found?.steps?.from).toBe(at(6));
    expect((found?.steps?.from ?? 0) + (found?.steps?.frames ?? 0)).toBe(at(24));
    expect(found?.compare?.from).toBe(at(24));
    expect(found?.signs).toEqual([]);
    expect(found?.hook?.frames).toBe(Math.min(72, at(6)));
    expect(found?.compare?.cards.map((c) => c.image)).toEqual([null, null]);
  });
});

describe("a circle by hand over something seen in a take (C6c)", () => {
  // The take over words 6-8 is a video (v2, focus left); over 20-23, a photo seen whole (f1).
  const marked = (over: Partial<CameraPlanAnswer> = {}) =>
    doc({ mark: { at: 7, what: "la tela cortada" }, ...over });
  const box = { x: 0.3, y: 0.4, w: 0.2, h: 0.1 };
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
  const props = (plan: ReturnType<typeof doc>) =>
    cameraVideoProps({
      edit: { id: "e1", format: "9x16" },
      plan,
      transcript: said,
      assets: [asset("rec", "v1", "video"), asset("a2", "v2", "video"), asset("f1", "f1", "photo")],
      brand: { accent: null, font: null },
      brandLogo: null,
      copies: "render",
      base: "",
    });

  it("keeps what the AI chose to circle, still without a place, and goes back to it the same way", () => {
    const plan = marked();
    expect(plan.mark).toEqual({ at: 7, what: "la tela cortada", box: null });
    expect(checkCameraTexts(plan, said)).toEqual([]);
    expect(JSON.parse(cameraPlanJson(plan, catalog)).mark).toEqual({
      at: 7,
      what: "la tela cortada",
    });
    expect(doc().mark).toBeNull();
  });

  it("drops it if its word has no take over it or went out, and keeps the rest", () => {
    for (const plan of [
      marked({ mark: { at: 12, what: "algo" } }),
      marked({
        pieces: [
          { first: 14, last: 23, why: "" },
          { first: 24, last: 33, why: "" },
        ],
        covers: [{ first: 20, last: 23, moment: "f1.1", from: 0, link: "same", why: "" }],
      }),
    ]) {
      const found = checkCameraTexts(plan, said);
      expect(found.map((p) => p.mark)).toEqual([true]);
      const kept = withoutBadParts(plan, found);
      expect(kept?.mark).toBeNull();
      expect(kept?.covers).toEqual(plan.covers);
    }
  });

  it("is put, placed and taken out by hand; it goes with its word or its take", () => {
    let plan = setMark(doc(), 7, "  la tela ");
    expect(plan.mark).toEqual({ at: 7, what: "la tela", box: null });
    expect(setMark(plan, 12, "algo")).toBe(plan);
    plan = setMarkBox(plan, box);
    expect(plan.mark?.box).toEqual(box);
    // The same word keeps its place; another one is marked again.
    expect(setMark(plan, 7, "el corte").mark?.box).toEqual(box);
    expect(setMark(plan, 21, "la bolsa").mark).toEqual({ at: 21, what: "la bolsa", box: null });
    expect(cameraPlanDocSchema.safeParse(plan).success).toBe(true);
    const out = setWordsKept(plan, said, { first: 7, last: 7 }, false);
    expect(out.ok && out.plan.mark).toBeNull();
    expect(removeCovers(plan, { first: 6, last: 6 }).mark).toBeNull();
    const other = setCover(plan, catalog, { first: 6, last: 8 }, "f1.1");
    expect(other.ok && other.plan.mark).toBeNull();
    expect(removeCovers(plan, { first: 20, last: 20 }).mark).toEqual(plan.mark);
    expect(removeMark(plan).mark).toBeNull();
  });

  it("finds the place on the frame as the take is framed, and back", () => {
    const media = { width: 1920, height: 1080 };
    const frame = { width: 1080, height: 1920 };
    // Filling a tall frame, cropped on the left (focus 0.15): the box is seen bigger.
    const [x0 = 0, y0 = 0, x1 = 0, y1 = 0] = markInFrame(box, media, frame, "cover", 0.15) ?? [];
    expect(y1 - y0).toBeCloseTo(0.1);
    expect(x1 - x0).toBeGreaterThan(0.2);
    const back = pointInTake({ x: (x0 + x1) / 2, y: (y0 + y1) / 2 }, media, frame, "cover", 0.15);
    expect(back.x).toBeCloseTo(0.3);
    expect(back.y).toBeCloseTo(0.4);
    // Whole: the take is a band in the middle of the frame.
    const [w0 = 0, h0 = 0, w1 = 0, h1 = 0] =
      markInFrame({ x: 0.5, y: 0.5, w: 1, h: 1 }, media, frame, "fit", 0.5) ?? [];
    expect([w0, w1]).toEqual([0, 1]);
    expect(h1 - h0).toBeCloseTo((1080 * (1080 / 1920)) / 1920);
    expect(markInFrame(box, { width: 0, height: 0 }, frame, "cover", 0.5)).toBeNull();
    // The take grows slowly from the middle: a point touched is taken back to where it was.
    expect(coverDrift(0, 30)).toBe(1);
    expect(coverDrift(30, 30)).toBeCloseTo(1.06);
    expect(undrift({ x: 0.5 + 0.106, y: 0.5 }, 1.06).x).toBeCloseTo(0.6);
  });

  it("takes the AI's box only if it saw it, and of a size that can be circled", () => {
    expect(markBoxOf({ found: true, ...box })).toEqual(box);
    expect(markBoxOf({ found: false, ...box })).toBeNull();
    expect(markBoxOf({ found: true, x: 0.5, y: 0.5, w: 0.01, h: 0.1 })).toBeNull();
    expect(markBoxOf({ found: true, x: 0.5, y: 0.5, w: 0.9, h: 0.9 })).toBeNull();
  });

  it("carries the footage's color to the player, and nothing when natural (K1)", () => {
    const cold = {
      temperature: -35,
      saturation: -5,
      contrast: 5,
      brightness: 0,
      greens: 0,
      blues: 0,
      reds: 0,
      whites: 0,
      light: 0,
    };
    expect(props({ ...marked(), color: cold })?.color).toEqual(cold);
    expect(props(marked())?.color).toBeNull();
    const natural = {
      temperature: 0,
      saturation: 0,
      contrast: 0,
      brightness: 0,
      greens: 0,
      blues: 0,
      reds: 0,
      whites: 0,
      light: 0,
    };
    expect(props({ ...marked(), color: natural })?.color).toBeNull();
    expect(cameraPlanDocSchema.safeParse({ ...marked(), color: cold }).success).toBe(true);
    expect(
      cameraPlanDocSchema.safeParse({ ...marked(), color: { ...cold, contrast: 300 } }).success,
    ).toBe(false);
  });

  it("is drawn on its take from its word, only once it has a place", () => {
    const plan = setMarkBox(marked(), box);
    const pieces = cutPieces(said, plan.pieces);
    const found = props(plan);
    const cover = found?.covers[0];
    expect(cover?.size).toEqual({ width: 1920, height: 1080 });
    expect(cover?.mark?.at).toBe((wordFrame(said, pieces, 7, "start") ?? 0) - (cover?.from ?? 0));
    expect(cover?.mark?.box).toEqual(
      markInFrame(box, { width: 1920, height: 1080 }, { width: 1080, height: 1920 }, "cover", 0.15),
    );
    expect(found?.covers[1]?.mark).toBeNull();
    expect(props(marked())?.covers.every((c) => c.mark === null)).toBe(true);
    // The marker sounds when it starts to draw.
    const scratch = found?.sound.make.effects?.find((c) => c.kind === "scratch");
    expect(scratch?.at).toBeCloseTo(((cover?.from ?? 0) + (cover?.mark?.at ?? 0)) / 30);
  });
});

describe("orders said in the recording (ADR 0053, D1)", () => {
  const order = (over: Partial<NonNullable<CameraPlanAnswer["orders"]>[number]> = {}) => ({
    first: 0,
    last: 3,
    asked: "Que se corte lo de antes de empezar",
    keep: false,
    done: true,
    how: "Lo saqué.",
    ...over,
  });
  const ordered = (orders: CameraPlanAnswer["orders"], over: Partial<CameraPlanAnswer> = {}) =>
    checkCameraOrders(doc({ orders, ...over }), said);

  it("takes an order whose words went out of the video", () => {
    expect(ordered([order()])).toEqual([]);
    expect(doc({ orders: [order()] }).orders).toEqual([order()]);
  });

  it("refuses an order whose words stayed, unless it is also for the audience", () => {
    const stayed = ordered([order({ first: 4, last: 6, asked: "Una frase acá" })]);
    expect(stayed).toHaveLength(1);
    expect(stayed[0]?.order).toBe(0);
    expect(stayed[0]?.message).toContain("4, 5, 6");
    expect(ordered([order({ first: 4, last: 6, keep: true })])).toEqual([]);
  });

  it("refuses orders over words that do not exist, backwards or stepping on each other", () => {
    expect(ordered([order({ first: 90, last: 92 })])[0]?.message).toContain("no existen");
    expect(ordered([order({ first: 3, last: 1 })])[0]?.message).toContain("al revés");
    expect(ordered([order(), order({ first: 2, last: 3 })])[0]?.message).toContain("se pisa");
  });

  it("drops only the bad order when it still has a problem", () => {
    const plan = doc({ orders: [order(), order({ first: 4, last: 5, asked: "Otra" })] });
    const kept = withoutBadParts(plan, checkCameraOrders(plan, said));
    expect(kept?.orders?.map((o) => o.asked)).toEqual([order().asked]);
    expect(kept?.pieces).toEqual(plan.pieces);
  });

  it("keeps the color the AI chose, with the other controls as filmed", () => {
    const lit = doc({
      color: { temperature: 5, saturation: 0, contrast: 0, brightness: 20, light: 40 },
    });
    expect(lit.color).toMatchObject({
      temperature: 5,
      brightness: 20,
      light: 40,
      greens: 0,
      whites: 0,
    });
    expect(cameraPlanDocSchema.safeParse(lit).success).toBe(true);
    expect(doc().color).toBeUndefined();
  });

  it("shows the AI its orders and the current color within its range", () => {
    const plan = {
      ...doc({ orders: [order()] }),
      color: {
        ...doc().color,
        temperature: 90,
        saturation: 0,
        contrast: -80,
        brightness: 10,
        greens: 0,
        blues: 0,
        reds: 0,
        whites: 0,
        light: 80,
      },
    };
    const json = JSON.parse(cameraPlanJson(plan, catalog));
    expect(json.orders).toEqual([order()]);
    expect(json.color).toEqual({
      temperature: 60,
      saturation: 0,
      contrast: -60,
      brightness: 10,
      light: 60,
    });
  });
});

describe("the starts to choose from (ADR 0054)", () => {
  const other = (text: string) => ({ text, why: "Da intriga" });

  it("puts the AI's first, without repeated or invented ones", () => {
    const openings = [other("la tela, se corta"), other("Nunca tires la bolsa")];
    expect(doc({ hook: "La tela se corta", openings }).openings).toEqual([
      { text: "La tela se corta", why: "" },
      other("Nunca tires la bolsa"),
    ]);
    // A number nobody said, and nothing to choose from.
    expect(
      doc({ hook: "La tela se corta", openings: [other("Tu bolsa por 500")] }).openings,
    ).toEqual([]);
    expect(doc({ hook: "", openings }).openings).toEqual([]);
  });

  it("goes back to the AI with only the others, and a bad start is not offered", () => {
    const plan = doc({ hook: "La tela se corta", openings: [other("Nunca tires la bolsa")] });
    expect(JSON.parse(cameraPlanJson(plan, catalog)).openings).toEqual([
      other("Nunca tires la bolsa"),
    ]);
    const bad = doc({ hook: "Tu bolsa por 500", openings: [other("Nunca tires la bolsa")] });
    const left = withoutBadParts(bad, checkCameraTexts(bad, said));
    expect(left).toMatchObject({ hook: null, openings: [other("Nunca tires la bolsa")] });
  });
});
