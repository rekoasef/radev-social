import type { EditAsset } from "@radev/db";
import { describe, expect, it } from "vitest";
import { buildEditCut } from "./edit-cut";

const at = new Date("2026-12-09T12:00:00Z");
const edit = { id: "e1", format: "9x16" as const };

const asset = (ref: string, over: Partial<EditAsset> = {}): EditAsset => ({
  id: `id-${ref}`,
  editId: "e1",
  ref,
  kind: "video",
  originalName: `${ref}.mov`,
  file: `edits/e1/original/${ref}.mov`,
  mime: "video/quicktime",
  bytes: 1,
  seconds: 20,
  width: 1920,
  height: 1080,
  preparedFile: `edits/e1/prepared/${ref}.mp4`,
  frames: [0.2, 2.2, 4.2].map((t) => ({ at: t, file: `edits/e1/frames/${ref}/${t}.jpg` })),
  preparedAt: at,
  problem: null,
  createdAt: at,
  ...over,
});

const scene = (asset: string, from: number, seconds: number) => ({
  asset,
  from,
  seconds,
  say: "",
  title: "",
  chips: [],
  keepSound: false,
  why: "Linda.",
});

const plan = {
  idea: "Un aviso.",
  scenes: [scene("v1", 2, 3.5), scene("f1", 0, 4)],
  end: null,
  music: { asset: "m1", volume: 0.2 },
  missing: [],
  discarded: [],
  questions: [],
  request: null,
};

const assets = [
  asset("v1"),
  asset("f1", { kind: "photo", preparedFile: "edits/e1/prepared/f1.jpg", seconds: null }),
  asset("m1", { kind: "music", preparedFile: "edits/e1/prepared/m1.m4a", frames: null }),
];

describe("the cut on the editor page", () => {
  it("plays the editor's copies and lists each scene with its start", () => {
    const cut = buildEditCut(edit, { version: 3, data: plan }, null, assets);
    expect(cut?.player.base).toBe("/media/edits/e1/");
    expect(cut?.player.assets).toEqual({
      v1: { kind: "video", src: "proxy/v1.mp4", width: 1920, height: 1080 },
      f1: { kind: "photo", src: "prepared/f1.jpg", width: 1920, height: 1080 },
    });
    expect(cut?.player.music).toBe("prepared/m1.m4a");
    expect(cut?.scenes.map((s) => s.startFrame)).toEqual([0, 105]);
    expect(cut?.scenes[0]?.span).toBe("del 2,0 s al 5,5 s");
    expect(cut?.scenes[0]?.thumbnail).toBe("/media/edits/e1/frames/v1/2.2.jpg");
    expect(cut?.seconds).toBe(7.5);
    expect(cut?.checked).toBe(false);
  });

  it("marks the check's doubts only when it checked this version", () => {
    const check = {
      planVersion: 3,
      scenes: [
        { scene: 1, seen: "Una casa", ok: true, problem: "" },
        { scene: 2, seen: "Un árbol", ok: false, problem: "No se ve la pileta." },
      ],
    };
    const cut = buildEditCut(edit, { version: 3, data: plan }, { data: check }, assets);
    expect(cut?.checked).toBe(true);
    expect(cut?.scenes.map((s) => s.doubt)).toEqual([
      null,
      { seen: "Un árbol", problem: "No se ve la pileta." },
    ]);
    const old = buildEditCut(edit, { version: 4, data: plan }, { data: check }, assets);
    expect(old?.checked).toBe(false);
    expect(old?.scenes.every((s) => s.doubt === null)).toBe(true);
  });

  it("returns nothing without a readable plan", () => {
    expect(buildEditCut(edit, null, null, assets)).toBeNull();
    expect(buildEditCut(edit, { version: 1, data: { idea: 1 } }, null, assets)).toBeNull();
  });
});
