import type { EditFormat } from "@radev/core";
import { describe, expect, it } from "vitest";
import { cleanCameraProps } from "../edits/publish";
import type { Transcript } from "../transcript";
import { cameraCaptionsOf, setCameraStyle, setCoverSplit, setLogoAt, setWordsKept } from "./edit";
import { type CameraPlanAnswer, type CameraPlanDoc, cameraPlanDoc } from "./plan";
import { cameraPlanJson } from "./prompts";
import { cameraVideoProps } from "./props";
import { logoPlace, logoSide } from "./style";

const said: Transcript = {
  seconds: 14,
  phrases: [0, 1].map((p) => ({
    start: 1 + p * 6,
    end: 6 + p * 6,
    words: Array.from({ length: 10 }, (_, i) => ({
      id: p * 10 + i,
      word: `palabra${p * 10 + i}`,
      start: 1 + p * 6 + i / 2,
      end: 1.5 + p * 6 + i / 2,
    })),
  })),
};
const catalog = {
  clips: [{ assetId: "a2", ref: "v2", seconds: 8 }],
  moments: [
    {
      id: "v2.1",
      clip: "v2",
      from: 0,
      to: 7,
      shows: "Tela",
      goesWith: [],
      steady: true,
      focus: "center" as const,
    },
  ],
};
const doc = (over: Partial<CameraPlanAnswer> = {}): CameraPlanDoc =>
  cameraPlanDoc(
    {
      idea: "x",
      pieces: [0, 10].map((first) => ({ first, last: first + 9, why: "" })),
      covers: [{ first: 3, last: 5, moment: "v2.1", from: 0, link: "same", why: "", split: false }],
      spelling: [],
      strong: [7, 14],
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
      logoAt: 12,
      closing: "",
      music: { beatAt: 7, silence: null },
      look: null,
      camera: null,
      effects: null,
      labels: [],
      graphics: [],
      orders: [],
      color: null,
      removed: [],
      doubts: [],
      ...over,
    },
    said,
    catalog,
    { assetId: "rec", request: null },
  );
const sober = (over: Partial<CameraPlanAnswer> = {}) => setCameraStyle(doc(over), "sober");
const build = (
  plan: CameraPlanDoc,
  { format = "9x16", logo = "/media/logo.png" }: { format?: EditFormat; logo?: string | null } = {},
) => {
  const asset = (id: string, ref: string) => ({
    id,
    ref,
    kind: "video" as const,
    preparedFile: `edits/e1/prepared/${ref}.mp4`,
    width: 1080,
    height: 1920,
    seconds: 14,
    preparedAt: new Date(),
    problem: null,
  });
  const props = cameraVideoProps({
    edit: { id: "e1", format },
    plan,
    transcript: said,
    assets: [asset("rec", "v1"), asset("a2", "v2")],
    brand: { accent: null, font: null },
    brandLogo: logo,
    copies: "render",
    base: "",
  });
  if (!props) throw new Error("no props");
  return props;
};

describe("the energetic style (ADR 0049)", () => {
  it("is the only one with strong effects, and its sweeps sound", () => {
    const energetic = build(setCameraStyle(doc(), "energetic"));
    expect(build(doc()).accents).toEqual([]);
    expect(build(sober()).accents).toEqual([]);
    expect(energetic.accents.length).toBeGreaterThan(0);
    const whooshes = (props: typeof energetic) =>
      (props.sound.make.effects ?? []).filter((cue) => cue.kind === "whoosh").length;
    const sweeps = energetic.accents.filter((a) => a.kind === "sweep").length;
    expect(whooshes(energetic)).toBe(whooshes(build(doc())) + sweeps);
  });

  it("leaves the cover clean", () => {
    expect(cleanCameraProps(build(setCameraStyle(doc(), "energetic"))).accents).toEqual([]);
  });
});

describe("the sober style (C9)", () => {
  it("leaves a video nobody changed as it was", () => {
    const props = build(doc());
    expect(props).toMatchObject({ style: "lively", sideLogo: null });
    expect(props.shots[0]?.zoom).toBe(1.35);
    expect(props.covers[0]?.enter).toBe("whip");
    expect(props.captions.settings).toEqual({ show: true, y: 0.72, size: "medium" });
    expect(props.captions.words.some((w) => w.strong)).toBe(true);
  });

  it("hardly moves the camera", () => {
    const zooms = build(sober()).shots.map((s) => s.zoom);
    expect(zooms[0]).toBe(1);
    expect(Math.max(...zooms)).toBeLessThanOrEqual(1.25);
    expect(new Set(zooms).size).toBeGreaterThan(1);
  });

  it("cuts to the takes, without their sound nor the strong words'", () => {
    const cues = (plan: CameraPlanDoc) => {
      const props = build(plan);
      return { enter: props.covers[0]?.enter, effects: props.sound.make.effects ?? [] };
    };
    expect(cues(doc()).effects.map((e) => e.kind)).toEqual(
      expect.arrayContaining(["whoosh", "pop"]),
    );
    const calm = cues(sober());
    expect(calm.enter).toBe("cut");
    expect(calm.effects.some((e) => e.kind === "whoosh" || e.kind === "pop")).toBe(false);
    expect(cues(setCoverSplit(sober(), 4, true)).enter).toBe("cut");
  });

  it("starts with small captions, and keeps the ones the operator left", () => {
    expect(build(sober()).captions.words.some((w) => w.strong)).toBe(false);
    expect(cameraCaptionsOf(sober(), "9x16")).toEqual({ show: true, y: 0.65, size: "small" });
    const mine = { show: false, y: 0.5, size: "large" as const };
    expect(cameraCaptionsOf({ ...sober(), captions: mine }, "9x16")).toEqual(mine);
  });

  it("shows the logo a moment beside the face, from its word", () => {
    // The second piece starts at word 10; word 12, a second later.
    const props = build(sober());
    const second = props.pieces[1]?.from ?? 0;
    expect(props.sideLogo).toMatchObject({ src: "/media/logo.png", frames: 60, side: "right" });
    expect((props.sideLogo?.from ?? 0) - second).toBeGreaterThan(25);
  });

  it("does not show it under a take, over another text, without a logo or without a face", () => {
    expect(build(sober({ logoAt: 4 })).sideLogo).toBeNull();
    expect(build(sober({ signs: [{ at: 12, text: "Palabra" }] })).sideLogo).toBeNull();
    expect(build(sober(), { logo: null }).sideLogo).toBeNull();
    expect(build(sober(), { format: "16x9" }).sideLogo).toBeNull();
    // It leaves when a take comes: word 3, a second after word 1.
    const short = build(sober({ logoAt: 1 })).sideLogo;
    expect(short?.frames).toBeLessThan(60);
    expect((short?.from ?? 0) + (short?.frames ?? 0)).toBe(build(sober()).covers[0]?.from);
  });

  it("keeps its word only if it stays, and the AI gets it back", () => {
    expect(doc({ logoAt: 40 }).logoAt).toBeNull();
    expect(JSON.parse(cameraPlanJson(doc(), catalog)).logoAt).toBe(12);
    const out = setWordsKept(sober(), said, { first: 12, last: 12 }, false);
    if (!out.ok) throw new Error(out.message);
    const plan = out.plan;
    expect(build(plan).sideLogo).toBeNull();
    expect(setLogoAt(plan, 12)).toBe(plan);
    expect(setLogoAt(plan, null).logoAt).toBeNull();
  });

  it("places it on the side with room, inside the frame and off the face", () => {
    for (const frame of [
      { width: 1080, height: 1920 },
      { width: 1920, height: 1080 },
    ]) {
      for (const x of [0.2, 0.4, 0.5, 0.6, 0.85]) {
        for (const zoom of [1, 1.25]) {
          const face = { x: x * frame.width, y: 0.35 * frame.height };
          const place = logoPlace(face, zoom, logoSide({ x, y: 0.35 }), frame);
          expect(place.width).toBeGreaterThan(200);
          expect(place.left).toBeGreaterThanOrEqual(49);
          expect(place.left + place.width).toBeLessThanOrEqual(frame.width - 49);
          expect(place.left >= face.x + 200 || place.left + place.width <= face.x - 200).toBe(true);
        }
      }
    }
  });
});
