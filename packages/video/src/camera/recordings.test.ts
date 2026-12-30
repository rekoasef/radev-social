import { describe, expect, it } from "vitest";
import type { EditTranscriptDoc, Transcript } from "../transcript";
import { cutPieces } from "./cut";
import { type CameraPlanAnswer, type CameraPlanDoc, cameraPlanDoc } from "./plan";
import { cameraPlanRules, cameraTranscriptText } from "./prompts";
import { type CameraVideoProps, cameraVideoProps, personAt, withCameraSound } from "./props";
import {
  joinTranscripts,
  recordedSeconds,
  recordingParts,
  sameRecordings,
  setFace,
  splitTranscript,
} from "./recordings";

/** Ten words, half a second each, from second 1; the recording ends right after the last. */
const said = (name: string, seconds = 6.2): Transcript => ({
  seconds,
  phrases: [
    {
      start: 1,
      end: 6,
      words: Array.from({ length: 10 }, (_, i) => ({
        id: i,
        word: `${name}${i}`,
        start: 1 + i / 2,
        end: 1.5 + i / 2,
      })),
    },
  ],
});
const sitting = { assetId: "a", ref: "v1", transcript: said("sentado") };
const standing = { assetId: "b", ref: "v2", transcript: said("parado", 9) };
const both = joinTranscripts([sitting, standing]);

const answer = (over: Partial<CameraPlanAnswer> = {}): CameraPlanAnswer => ({
  idea: "x",
  pieces: [
    { first: 0, last: 9, why: "" },
    { first: 10, last: 19, why: "" },
  ],
  covers: [],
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
  logoAt: null,
  look: null,
  closing: "",
  music: { beatAt: 0, silence: null },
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
const doc = (over: Partial<CameraPlanAnswer> = {}): CameraPlanDoc =>
  cameraPlanDoc(
    answer(over),
    both,
    { clips: [], moments: [] },
    { assetId: "a", recordings: ["a", "b"], request: null },
  );
const build = (
  plan: CameraPlanDoc,
  transcript: EditTranscriptDoc = both,
  gone: string[] = [],
): CameraVideoProps | null =>
  cameraVideoProps({
    edit: { id: "e1", format: "9x16" },
    plan,
    transcript,
    assets: [
      { id: "a", ref: "v1", width: 1080, height: 1920, seconds: 6.2 },
      { id: "b", ref: "v2", width: 1920, height: 1080, seconds: 9 },
    ]
      .filter((a) => !gone.includes(a.id))
      .map((a) => ({
        ...a,
        kind: "video" as const,
        preparedFile: `edits/e1/prepared/${a.ref}.mp4`,
        preparedAt: new Date(),
        problem: null,
      })),
    brand: { accent: null, font: null },
    brandLogo: "/logo.png",
    copies: "render",
    base: "",
  });

describe("the transcripts of several recordings (C10)", () => {
  it("go one after the other, with the words numbered all along", () => {
    expect(both.parts).toEqual([
      { assetId: "a", ref: "v1", from: 0, seconds: 6.2 },
      { assetId: "b", ref: "v2", from: 8, seconds: 9 },
    ]);
    const words = both.phrases.flatMap((p) => p.words);
    expect(words.map((w) => w.id)).toEqual(Array.from({ length: 20 }, (_, i) => i));
    expect(words[10]).toMatchObject({ word: "parado0", start: 9 });
    expect(both).toMatchObject({ assetId: "a", ref: "v1", seconds: 17 });
    expect(recordedSeconds(both)).toBeCloseTo(15.2);
  });

  it("leave a single one as it always was", () => {
    const one = joinTranscripts([sitting]);
    expect(one).toEqual({ ...sitting.transcript, assetId: "a", ref: "v1" });
    expect(recordingParts(one)).toEqual([{ assetId: "a", ref: "v1", from: 0, seconds: 6.2 }]);
  });

  it("come apart again, to hear only the new ones and in another order", () => {
    const apart = splitTranscript(both);
    expect(apart.map((p) => p.ref)).toEqual(["v1", "v2"]);
    expect(apart[1]?.transcript.phrases[0]).toMatchObject({ start: 1, end: 6 });
    expect(joinTranscripts(apart)).toEqual(both);
    const [first, second] = apart;
    if (!first || !second) throw new Error("two recordings");
    const turned = joinTranscripts([second, first]);
    expect(turned.phrases[0]?.words[0]).toMatchObject({ id: 0, word: "parado0", start: 1 });
  });

  it("keep a cut good when one is added at the end, and only then", () => {
    const old = { assetId: "a" };
    expect(sameRecordings(old, joinTranscripts([sitting]))).toBe(true);
    expect(sameRecordings(old, both)).toBe(true);
    expect(sameRecordings(old, joinTranscripts([standing, sitting]))).toBe(false);
    expect(sameRecordings(doc(), both)).toBe(true);
    expect(sameRecordings(doc(), joinTranscripts([sitting]))).toBe(false);
  });
});

describe("a cut of several recordings (C10)", () => {
  it("never goes past the end of a recording into the next one", () => {
    const [first, second] = cutPieces(both, doc().pieces);
    if (!first || !second) throw new Error("two pieces");
    expect((first.source + first.frames) / 30).toBeLessThanOrEqual(6.2 + 0.02);
    expect(second.source / 30).toBeGreaterThan(8);
  });

  it("plays each piece from its recording, on its own seconds", () => {
    const props = build(doc());
    expect(props?.people.map((p) => p.src)).toEqual(["prepared/v1.mp4", "prepared/v2.mp4"]);
    expect(props?.pieces.map((p) => p.person)).toEqual([0, 1]);
    // Both start at second 1 of their recording, less the air before.
    expect(props?.pieces[1]?.source).toBe(props?.pieces[0]?.source);
    if (!props) throw new Error("no props");
    const change = props.pieces[1]?.from ?? 0;
    expect(personAt(props, change - 1)?.asset).toBe("a");
    expect(personAt(props, change)?.asset).toBe("b");
  });

  it("has a face in each one, marked apart", () => {
    const marked = setFace(setFace(doc(), "a", { x: 0.3, y: 0.3 }), "b", { x: 0.5, y: 0.6 });
    expect(marked).toMatchObject({ face: { x: 0.3, y: 0.3 }, faces: { b: { x: 0.5, y: 0.6 } } });
    const faces = build(marked)?.people.map((p) => p.face);
    expect(faces?.[0]).toMatchObject({ x: 0.3, y: 0.3 });
    expect(faces?.[1]?.y).toBeCloseTo(0.6);
  });

  it("does not carry a text behind the person nor the logo over to the next recording", () => {
    const big = build(doc({ big: [{ at: 9, text: "sentado9" }] }));
    const change = big?.pieces[1]?.from ?? 0;
    const word = big?.behind[0];
    if (word) expect(word.from + word.frames).toBeLessThanOrEqual(change);
    const logo = build({ ...doc({ logoAt: 8 }), style: "sober" })?.sideLogo;
    expect((logo?.from ?? 0) + (logo?.frames ?? 0)).toBe(change);
  });

  it("does without a recording that no piece uses, not without one it needs", () => {
    const first = doc({ pieces: [{ first: 0, last: 9, why: "" }] });
    expect(build(first, both, ["b"])).not.toBeNull();
    expect(build(doc(), both, ["b"])).toBeNull();
  });

  it("gets each one's clean voice", () => {
    const props = build(doc());
    if (!props) throw new Error("no props");
    const voices = ["sound/voice.wav", "sound/voice-2.wav"];
    const ready = withCameraSound(props, { music: null, effects: null, voices });
    expect(ready.people.map((p) => p.voice)).toEqual(voices);
  });

  it("tells the AI which recording each phrase is from, on its own seconds", () => {
    const text = cameraTranscriptText(both);
    expect(text).toContain("## Grabación 1 (v1)\nTramo 1 [1.0-6.0 s]: 0:sentado0@1.0");
    expect(text).toContain("## Grabación 2 (v2)\nTramo 2 [1.0-6.0 s]: 10:parado0@1.0");
    expect(cameraTranscriptText(joinTranscripts([sitting]))).not.toContain("##");
    expect(cameraPlanRules({ hasCatalog: false, several: true })).toContain("varias grabaciones");
    expect(cameraPlanRules({ hasCatalog: false })).not.toContain("varias grabaciones");
  });
});
