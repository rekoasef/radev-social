import { describe, expect, it } from "vitest";
import type { EditPlan } from "./plan";
import { EDIT_MUSIC_BED, type EditPropsAsset, editVideoProps } from "./props";

const at = new Date("2026-12-09T12:00:00Z");
const asset = (ref: string, over: Partial<EditPropsAsset> = {}): EditPropsAsset => ({
  ref,
  kind: "video",
  preparedFile: `edits/e1/prepared/${ref}.mp4`,
  width: 1920,
  height: 1080,
  seconds: 20,
  preparedAt: at,
  problem: null,
  ...over,
});

const plan: Pick<EditPlan, "scenes" | "end" | "music" | "audio" | "captions"> = {
  scenes: [
    { asset: "v1", from: 0, seconds: 3, say: "", title: "", chips: [], keepSound: false, why: "" },
  ],
  end: null,
  music: { asset: null, volume: 0.2 },
};

const input = (over: Partial<Parameters<typeof editVideoProps>[0]> = {}) =>
  editVideoProps({
    edit: { id: "e1", format: "9x16", voiceSource: "none" },
    plan,
    assets: [asset("v1"), asset("f1", { kind: "photo", preparedFile: "edits/e1/prepared/f1.jpg" })],
    voice: null,
    brand: { accent: "#ff0055", font: null },
    copies: "editor",
    brandLogo: null,
    bed: null,
    base: "/media/edits/e1/",
    ...over,
  });

describe("editVideoProps", () => {
  it("carries the footage's color, and nothing when natural (K1)", () => {
    const warm = {
      temperature: 40,
      saturation: 10,
      contrast: 5,
      brightness: 0,
      greens: 0,
      blues: 0,
      reds: 0,
      whites: 0,
      light: 0,
    };
    expect(input({ plan: { ...plan, color: warm } }).plan.color).toEqual(warm);
    expect(input().plan.color).toBeNull();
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
    expect(input({ plan: { ...plan, color: natural } }).plan.color).toBeNull();
  });

  it("the editor plays the light copies; the render, the 1920 px ones", () => {
    expect(input().assets.v1?.src).toBe("proxy/v1.mp4");
    expect(input({ copies: "render", base: "" }).assets.v1?.src).toBe("prepared/v1.mp4");
    // Photos have one copy.
    expect(input().assets.f1?.src).toBe("prepared/f1.jpg");
  });

  it("without uploaded music, the one made by code (if it exists)", () => {
    expect(input().music).toBeNull();
    expect(input({ bed: EDIT_MUSIC_BED }).music).toBe("music/bed.wav");
    const uploaded = input({
      plan: { ...plan, music: { asset: "m1", volume: 0.3 } },
      assets: [
        asset("v1"),
        asset("m1", { kind: "music", preparedFile: "edits/e1/prepared/m1.m4a" }),
      ],
      bed: EDIT_MUSIC_BED,
    });
    expect(uploaded.music).toBe("prepared/m1.m4a");
  });

  it("the edit's own logo wins over the brand's", () => {
    expect(input({ brandLogo: "brand/logo.png" }).logo).toBe("brand/logo.png");
    const own = input({
      brandLogo: "brand/logo.png",
      assets: [
        asset("v1"),
        asset("logo1", { kind: "logo", preparedFile: "edits/e1/prepared/logo1.png" }),
      ],
    });
    expect(own.logo).toBe("prepared/logo1.png");
  });

  it("leaves out files with a problem or not prepared", () => {
    const props = input({
      assets: [asset("v1", { problem: "ilegible" }), asset("v2", { preparedAt: null })],
    });
    expect(props.assets).toEqual({});
  });
});
