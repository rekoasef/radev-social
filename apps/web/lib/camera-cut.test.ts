import type { EditAsset } from "@radev/db";
import {
  type CameraPlanDoc,
  joinTranscripts,
  setFace,
  setWordsKept,
  splitTranscript,
  toggleStrong,
} from "@radev/video";
import { describe, expect, it } from "vitest";
import { buildCameraCut, cameraCutView } from "./camera-cut";

const at = new Date("2026-12-14T12:00:00Z");
const asset = (id: string, ref: string, over: Partial<EditAsset> = {}): EditAsset => ({
  id,
  editId: "e1",
  ref,
  kind: "video",
  recording: false,
  originalName: `${ref}.mp4`,
  file: `edits/e1/original/${ref}.mp4`,
  mime: "video/mp4",
  bytes: 1,
  seconds: 20,
  width: 1080,
  height: 1920,
  preparedFile: `edits/e1/prepared/${ref}.mp4`,
  frames: [],
  faces: null,
  preparedAt: at,
  problem: null,
  createdAt: at,
  ...over,
});

const word = (id: number, text: string, start: number) => ({
  id,
  word: text,
  start,
  end: start + 1,
});
const transcript = {
  assetId: "rec",
  ref: "v1",
  seconds: 12,
  phrases: [
    { start: 1, end: 5, words: ["bueno", "se", "corta", "tela"].map((w, i) => word(i, w, 1 + i)) },
    { start: 7, end: 9, words: ["y", "compras"].map((w, i) => word(i + 4, w, 7 + i)) },
  ],
};
const plan = {
  idea: "Cómo se hace.",
  pieces: [
    { first: 1, last: 3, why: "El paso." },
    { first: 4, last: 5, why: "El cierre." },
  ],
  covers: [
    {
      first: 2,
      last: 3,
      moment: "v2.1",
      from: 0,
      link: "related",
      why: "Es la tela.",
      asset: "v2",
      focus: "center",
      shows: "Una mesa con tela",
    },
  ],
  spelling: [
    { id: 1, word: "Se" },
    { id: 5, word: "comprás." },
  ],
  removed: ["La charla del principio."],
  doubts: [],
  assetId: "rec",
  request: null,
};
const build = (over: { plan?: unknown; assets?: EditAsset[] } = {}) =>
  buildCameraCut({
    edit: { id: "e1", format: "9x16" },
    plan:
      "plan" in over
        ? over.plan === null
          ? null
          : { data: over.plan as Record<string, unknown>, version: 3 }
        : { data: plan, version: 3 },
    transcript,
    catalog: {
      clips: [{ assetId: "a2", ref: "v2", seconds: 20 }],
      moments: [
        {
          id: "v2.1",
          clip: "v2",
          from: 0,
          to: 5,
          shows: "Una mesa con tela",
          goesWith: ["tela"],
          steady: true,
          focus: "center",
        },
      ],
    },
    assets: over.assets ?? [asset("rec", "v1", { recording: true }), asset("a2", "v2")],
    brand: { accent: "#e8432a", font: null, logo: "brands/radev/logo.png" },
    versions: [
      { version: 2, origin: "office", createdAt: at },
      { version: 3, origin: "operator", createdAt: at },
    ],
  });
const view = (change: (p: CameraPlanDoc) => CameraPlanDoc = (p) => p) => {
  const source = build();
  return source ? cameraCutView(source, change(source.plan)) : null;
};

describe("buildCameraCut", () => {
  it("reads what the editor needs, with no dates in the files", () => {
    const source = build();
    expect(source?.planVersion).toBe(3);
    expect(source?.versions.map((v) => v.byHand)).toEqual([false, true]);
    expect(source?.assets[0]).toMatchObject({ id: "rec", ref: "v1", ready: true });
    expect(source?.assets[0]).not.toHaveProperty("preparedAt");
  });

  it("has nothing to show of another recording, without its file or with another document", () => {
    expect(build({ plan: { ...plan, assetId: "old" } })).toBeNull();
    expect(build({ assets: [asset("a2", "v2")] })).toBeNull();
    expect(build({ plan: null })).toBeNull();
    expect(build({ plan: { scenes: [] } })).toBeNull();
  });
});

describe("cameraCutView", () => {
  it("says which recording each phrase is from, and whose face is marked (C10)", () => {
    const source = build({ assets: [asset("rec", "v1"), asset("a2", "v2"), asset("rec2", "v3")] });
    if (!source) throw new Error("no source");
    const [first] = splitTranscript(source.transcript);
    if (!first) throw new Error("no transcript");
    const transcript = joinTranscripts([first, { ...first, assetId: "rec2", ref: "v3" }]);
    const marked = setFace(source.plan, "rec2", { x: 0.4, y: 0.3 });
    const cut = cameraCutView({ ...source, transcript }, marked);
    const half = first.transcript.phrases.length;
    expect(cut?.phrases.map((p) => p.recording)).toEqual([
      ...Array(half).fill(0),
      ...Array(half).fill(1),
    ]);
    expect(cut?.phrases[half]?.at).toBe(cut?.phrases[0]?.at);
    expect(cut?.recordings.map((r) => [r.ref, r.faceMarked])).toEqual([
      ["v1", false],
      ["v3", true],
    ]);
    expect(cut?.recordingSeconds).toBeCloseTo(first.transcript.seconds * 2);
  });

  it("lists what stayed, well written, with the take over it", () => {
    const cut = view();
    expect(cut?.lines.map((l) => l.text)).toEqual(["Se corta tela", "y comprás."]);
    expect(cut?.lines[0]?.covers).toEqual([
      { ref: "v2", words: "corta tela", shows: "Una mesa con tela", related: true },
    ]);
    expect(cut?.lines[1]?.frame).toBe(cut?.player.pieces[0]?.frames);
    expect(cut?.player.base).toBe("/media/edits/e1/");
    expect(cut?.player.accent).toBe("#e8432a");
  });

  it("shows every word of the recording: what went out, how it is written and when it is said", () => {
    const words = view()?.phrases[0]?.words;
    expect(words?.map((w) => [w.text, w.kept])).toEqual([
      ["bueno", false],
      ["Se", true],
      ["corta", true],
      ["tela", true],
    ]);
    expect(words?.[0]?.frame).toBeNull();
    expect(words?.[1]).toMatchObject({ heard: "se", frame: 0 });
  });

  it("works out again a cut changed by hand: captions, strong word and what the code finds", () => {
    const cut = view((p) => {
      const out = setWordsKept(p, transcript, { first: 1, last: 3 }, false);
      return out.ok ? toggleStrong(out.plan, transcript, 5) : p;
    });
    expect(cut?.lines.map((l) => l.text)).toEqual(["y comprás."]);
    expect(cut?.player.covers).toEqual([]);
    expect(cut?.player.captions.words.map((w) => [w.word, w.strong])).toEqual([
      ["y", false],
      ["comprás.", true],
    ]);
    expect(cut?.problems.some((p) => p.includes("tiene que durar"))).toBe(true);
  });

  it("says which take is over which words, and offers the catalog with a frame of each moment", () => {
    const frames = [
      { at: 1, file: "edits/e1/frames/v2/1.jpg" },
      { at: 4, file: "edits/e1/frames/v2/4.jpg" },
    ];
    const source = buildCameraCut({
      edit: { id: "e1", format: "9x16" },
      plan: { data: plan, version: 1 },
      transcript,
      catalog: {
        clips: [{ assetId: "a2", ref: "v2", seconds: 20 }],
        moments: [
          {
            id: "v2.1",
            clip: "v2",
            from: 2,
            to: 5,
            shows: "Una mesa con tela",
            goesWith: [],
            steady: true,
            focus: "center",
          },
        ],
      },
      assets: [asset("rec", "v1", { recording: true }), asset("a2", "v2", { frames })],
      brand: { accent: null, font: null, logo: null },
      versions: [],
    });
    const cut = source ? cameraCutView(source, source.plan) : null;
    expect(cut?.covers).toEqual([
      {
        index: 0,
        first: 2,
        last: 3,
        ref: "v2",
        shows: "Una mesa con tela",
        related: true,
        split: false,
        marked: false,
      },
    ]);
    expect(cut?.moments).toEqual([
      {
        id: "v2.1",
        ref: "v2",
        shows: "Una mesa con tela",
        thumb: "/media/edits/e1/frames/v2/4.jpg",
      },
    ]);
    expect(cut?.recordings).toEqual([
      { id: "rec", ref: "v1", width: 1080, height: 1920, faceMarked: false, faceFollowed: false },
    ]);
    // A vertical recording fills a vertical video: the camera moves, aiming at the default face.
    expect(cut?.player.people[0]?.face).toMatchObject({ x: 0.5 });
    expect(cut?.player.shots.length).toBeGreaterThan(0);
  });
});
