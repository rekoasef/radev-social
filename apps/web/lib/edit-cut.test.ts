import type { EditAsset } from "@radev/db";
import { describe, expect, it } from "vitest";
import { brandStyle, buildEditCut } from "./edit-cut";

const at = new Date("2026-12-09T12:00:00Z");
const edit = {
  id: "e1",
  format: "9x16" as const,
  brief: "Un aviso",
  facts: "2 habitaciones",
  voiceSource: "none" as const,
};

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

const versions = [
  { version: 2, origin: "office" as const, createdAt: at },
  { version: 3, origin: "operator" as const, createdAt: at },
];
const build = (over: Partial<Parameters<typeof buildEditCut>[0]> = {}) =>
  buildEditCut({
    edit,
    plan: { version: 3, data: plan },
    check: null,
    checkedPlan: null,
    assets,
    brand: { accent: null, font: null, logo: null },
    versions,
    ...over,
  });

describe("the cut on the editor page", () => {
  it("plays the editor's copies, with an id on every scene", () => {
    const cut = build({
      brand: {
        accent: "#3B82F6",
        font: { family: "Inter Tight Variable", weight: 700 },
        logo: "lumus/brand/logo.png",
      },
    });
    expect(cut?.player.base).toBe("/media/edits/e1/");
    expect(cut?.player.assets).toEqual({
      v1: { kind: "video", src: "proxy/v1.mp4", width: 1920, height: 1080, seconds: 20 },
      f1: { kind: "photo", src: "prepared/f1.jpg", width: 1920, height: 1080, seconds: null },
    });
    expect(cut?.player.music).toBe("prepared/m1.m4a");
    expect(cut?.player.accent).toBe("#3B82F6");
    expect(cut?.player.font).toEqual({ family: "Inter Tight Variable", weight: 700 });
    // Without a logo of its own, the brand's.
    expect(cut?.player.logo).toBe("/media/lumus/brand/logo.png");
    expect(cut?.plan.scenes.map((s) => s.id)).toEqual(["s1", "s2"]);
    expect(cut?.player.plan.scenes).toBe(cut?.plan.scenes);
  });

  it("gives the editor each take's length and frames, and the versions", () => {
    const cut = build();
    expect(cut?.assets.v1?.seconds).toBe(20);
    expect(cut?.assets.f1?.seconds).toBeNull();
    expect(cut?.assets.v1?.frames[1]).toEqual({
      at: 2.2,
      url: "/media/edits/e1/frames/v1/2.2.jpg",
    });
    expect(cut?.assets.m1).toBeUndefined();
    expect(cut?.context.assets.map((a) => a.ref)).toEqual(["v1", "f1", "m1"]);
    expect(cut?.versions).toEqual([
      { version: 2, byHand: false, when: "9 dic 09:00" },
      { version: 3, byHand: true, when: "9 dic 09:00" },
    ]);
  });

  it("the check's doubts follow their scene, also after reordering", () => {
    const check = {
      planVersion: 2,
      scenes: [
        { scene: 1, seen: "Una casa", ok: true, problem: "" },
        { scene: 2, seen: "Un árbol", ok: false, problem: "No se ve la pileta." },
      ],
    };
    const moved = {
      ...plan,
      scenes: [
        { ...plan.scenes[1], id: "s2" },
        { ...plan.scenes[0], id: "s1" },
      ],
    };
    const cut = build({
      plan: { version: 3, data: moved },
      check: { data: check },
      checkedPlan: { version: 2, data: plan },
    });
    expect(cut?.checkedVersion).toBe(2);
    expect(cut?.doubts).toEqual({ s2: { seen: "Un árbol", problem: "No se ve la pileta." } });
    expect(cut?.plan.scenes[0]?.id).toBe("s2");
  });

  it("without the plan the check looked at, there are no doubts", () => {
    const check = { planVersion: 2, scenes: [{ scene: 1, seen: "", ok: false, problem: "Mal" }] };
    const cut = build({ check: { data: check }, checkedPlan: null });
    expect(cut?.checkedVersion).toBeNull();
    expect(cut?.doubts).toEqual({});
  });

  it("returns nothing without a readable plan", () => {
    expect(build({ plan: null })).toBeNull();
    expect(build({ plan: { version: 1, data: { idea: 1 } } })).toBeNull();
  });
});

describe("the brand's style", () => {
  it("takes the accent, the titles' typeface and the logo from the theme", () => {
    const style = brandStyle({
      stylePreset: "bold",
      themeTokens: {
        colors: { accent: "#ff0055" },
        fonts: { display: { family: "Fraunces", weight: 600 } },
        logoAsset: "7f9c1a52-1f0e-4c43-9d0a-2b6a1c3e4f50",
      },
      assets: [
        { id: "a0", role: "logo", path: "b/otro.png" },
        { id: "7f9c1a52-1f0e-4c43-9d0a-2b6a1c3e4f50", role: "logo", path: "b/logo.png" },
      ],
    });
    expect(style).toEqual({
      accent: "#ff0055",
      font: { family: "Fraunces Variable", weight: 600 },
      logo: "b/logo.png",
    });
  });

  it("without a logo chosen in the theme, the brand's first logo", () => {
    const style = brandStyle({
      stylePreset: "bold",
      themeTokens: {},
      assets: [
        { id: "h", role: "hero", path: "b/hero.png" },
        { id: "l", role: "logo", path: "b/logo.png" },
      ],
    });
    expect(style.logo).toBe("b/logo.png");
  });

  it("without a brand, the neutral style", () => {
    const none = { accent: null, font: null, logo: null };
    expect(brandStyle(null)).toEqual(none);
    expect(brandStyle({ stylePreset: "nope", themeTokens: {} })).toEqual(none);
  });
});
