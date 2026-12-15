import type { EditAsset } from "@radev/db";
import { describe, expect, it } from "vitest";
import { buildCameraCut } from "./camera-cut";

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
    plan: "plan" in over ? over.plan : plan,
    transcript,
    assets: over.assets ?? [asset("rec", "v1", { recording: true }), asset("a2", "v2")],
  });

describe("buildCameraCut", () => {
  it("lists what stayed, well written, with the take over it", () => {
    const cut = build();
    expect(cut?.lines.map((l) => l.text)).toEqual(["Se corta tela", "y comprás."]);
    expect(cut?.lines[0]?.covers).toEqual([
      { ref: "v2", words: "corta tela", shows: "Una mesa con tela", related: true },
    ]);
    expect(cut?.lines[1]?.frame).toBe(cut?.player.pieces[0]?.frames);
    expect(cut?.player.base).toBe("/media/edits/e1/");
  });

  it("marks what went out of the recording", () => {
    expect(build()?.phrases[0]?.runs).toEqual([
      { text: "bueno", kept: false },
      { text: "Se corta tela", kept: true },
    ]);
  });

  it("has nothing to show of another recording, without its file or with another document", () => {
    expect(build({ plan: { ...plan, assetId: "old" } })).toBeNull();
    expect(build({ assets: [asset("a2", "v2")] })).toBeNull();
    expect(build({ plan: null })).toBeNull();
    expect(build({ plan: { scenes: [] } })).toBeNull();
  });
});
