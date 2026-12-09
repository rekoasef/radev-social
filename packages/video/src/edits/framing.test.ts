import { describe, expect, it } from "vitest";
import {
  checkFrameArgs,
  checkFrameTimes,
  editFraming,
  nearestFrame,
  pickPlanFrames,
} from "./framing";
import { editCheckPlanJson, editMaterialJson, editPlanPrompt, editPlanRules } from "./prompts";

describe("framing a take", () => {
  it("always fills a vertical video, cropping a horizontal take", () => {
    expect(editFraming("9x16", 1920, 1080)).toBe("cover");
    expect(editFraming("9x16", 1080, 1920)).toBe("cover");
  });

  it("shows a vertical take or a square photo whole in a horizontal video", () => {
    expect(editFraming("16x9", 1080, 1920)).toBe("fit");
    expect(editFraming("16x9", 2000, 2000)).toBe("fit");
    expect(editFraming("16x9", 4000, 3000)).toBe("cover");
    expect(editFraming("16x9", 1920, 1080)).toBe("cover");
  });
});

describe("the check's frames", () => {
  it("spreads 3 to 8 frames over the scene's span", () => {
    expect(checkFrameTimes({ from: 2, seconds: 1 }, "video")).toEqual([2.17, 2.5, 2.83]);
    const long = checkFrameTimes({ from: 10, seconds: 12 }, "video");
    expect(long).toHaveLength(8);
    expect(long[0]).toBeGreaterThan(10);
    expect(long.at(-1)).toBeLessThan(22);
    expect(checkFrameTimes({ from: 0, seconds: 4 }, "photo")).toEqual([0]);
  });

  it("crops to what the viewer sees, or keeps the whole take", () => {
    const cover = checkFrameArgs("in.mp4", 3.456, "out.jpg", "9x16", "cover").join(" ");
    expect(cover).toContain("-ss 3.46");
    expect(cover).toContain("crop='min(iw,ih*1080/1920)':'min(ih,iw*1920/1080)'");
    expect(checkFrameArgs("in.mp4", 0, "o.jpg", "16x9", "fit").join(" ")).not.toContain("crop");
    // A photo: no seek (it would skip its only frame).
    expect(checkFrameArgs("f1.jpg", 0, "o.jpg", "16x9", "fit")).not.toContain("-ss");
  });
});

describe("the plan's frames", () => {
  const frames = (n: number) => Array.from({ length: n }, (_, i) => i);

  it("sends every frame when they fit", () => {
    const picked = pickPlanFrames([{ ref: "v1", frames: frames(10) }], 20);
    expect(picked[0]?.frames).toHaveLength(10);
  });

  it("keeps an even share of each take, at least two", () => {
    const picked = pickPlanFrames(
      [
        { ref: "v1", frames: frames(40) },
        { ref: "v2", frames: frames(40) },
        { ref: "f1", frames: frames(1) },
        { ref: "v3", frames: frames(3) },
      ],
      40,
    );
    expect(picked.map((p) => p.frames.length)).toEqual([19, 19, 1, 2]);
    expect(picked[0]?.frames[0]).toBe(0);
    expect(picked[0]?.frames.at(-1)).toBeGreaterThan(35);
  });

  it("finds the nearest stored frame", () => {
    const stored = [{ at: 0.2 }, { at: 0.7 }, { at: 1.2 }];
    expect(nearestFrame(stored, 0.9)?.at).toBe(0.7);
    expect(nearestFrame([], 1)).toBeUndefined();
  });
});

describe("what the AI is told", () => {
  const base = {
    format: "9x16" as const,
    voice: "elevenlabs" as const,
    voiceSeconds: null,
    hasLogo: false,
    music: null,
    hasBrand: false,
  };

  it("adapts the rules to the format, the voice and the music", () => {
    expect(editPlanRules(base)).toContain("vertical (9:16)");
    expect(editPlanRules(base)).not.toContain("marca.md");
    const own = editPlanRules({ ...base, voice: "uploaded", voiceSeconds: 31.24, music: "m1" });
    expect(own).toContain("(31,2 s)");
    expect(own).toContain("usá `m1`");
    expect(editPlanRules({ ...base, voice: "none", hasBrand: true })).toContain("marca.md");
  });

  it("asks for a first cut, a requested change or a cut with new material", () => {
    expect(editPlanPrompt(null)).toContain("primer corte");
    expect(editPlanPrompt({ note: "Más corto" })).toContain("«Más corto»");
    expect(editPlanPrompt({ note: null })).toContain("sumó material");
  });

  it("describes the material without the AI's internals", () => {
    const json = JSON.parse(
      editMaterialJson([
        {
          ref: "v1",
          kind: "video",
          originalName: "IMG_1.MOV",
          seconds: 15.73,
          width: 1080,
          height: 1920,
        },
        { ref: "f1", kind: "photo", originalName: "a.jpg", seconds: null, width: 10, height: 5 },
      ]),
    );
    expect(json).toEqual([
      { asset: "v1", tipo: "video", archivo: "IMG_1.MOV", segundos: 15.7, orientacion: "vertical" },
      { asset: "f1", tipo: "foto", archivo: "a.jpg", orientacion: "horizontal" },
    ]);
  });

  it("gives the check only what the viewer sees and hears", () => {
    const scene = {
      asset: "v1",
      from: 0,
      seconds: 3,
      say: "Hola",
      title: "",
      chips: [],
      keepSound: false,
      why: "secreto del editor",
    };
    const json = editCheckPlanJson({
      idea: "x",
      scenes: [scene, { ...scene, say: "Chau" }],
      end: { title: "Reservá", cta: "Escribinos" },
      music: { asset: null, volume: 0.2 },
      missing: [],
      discarded: [],
      questions: [],
    });
    expect(json).not.toContain("secreto");
    expect(JSON.parse(json)[1].placaFinal).toEqual({ title: "Reservá", cta: "Escribinos" });
  });
});
