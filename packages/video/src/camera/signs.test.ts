import { describe, expect, it } from "vitest";
import type { CameraFace } from "./shots";
import { SIGN_TOP, type SignScene, signTop } from "./signs";

const sign = { text: "3. Qué pasa después", from: 0, frames: 60 };
const scene = (over: Partial<SignScene> & { face?: CameraFace | null; zoom?: number } = {}) => {
  const { face = { x: 0.5, y: 0.38 }, zoom = 1, ...rest } = over;
  return {
    format: "9x16",
    shots: [{ at: 0, zoom, soft: false }],
    covers: [],
    faceAt: () => face,
    markedAt: () => true,
    type: "brand",
    captions: { show: true, y: 0.72, size: "medium" },
    ...rest,
  } satisfies SignScene;
};

describe("where a sign goes", () => {
  it("stays up while it does not touch the head", () => {
    expect(signTop(sign, scene())).toBe(SIGN_TOP);
    expect(signTop(sign, scene({ zoom: 1.2 }))).toBe(SIGN_TOP);
  });

  it("goes below the chin, over the captions, when the camera is close or the face is high", () => {
    for (const at of [scene({ zoom: 1.9 }), scene({ face: { x: 0.5, y: 0.2 } })]) {
      const top = signTop(sign, at);
      expect(top).toBeGreaterThan(0.55);
      // It ends before the captions start.
      expect(top * 1920 + 116).toBeLessThan(0.72 * 1920 - 40);
    }
  });

  it("goes low if the face was not marked: where it is is a guess", () => {
    expect(signTop(sign, scene({ markedAt: () => false }))).toBeGreaterThan(0.55);
  });

  it("stays up over a take and without a camera on a face", () => {
    const take = { from: 0, frames: 60, split: false };
    const guess = { markedAt: () => false };
    expect(signTop(sign, scene({ ...guess, covers: [take] }))).toBe(SIGN_TOP);
    expect(signTop(sign, scene({ ...guess, face: null }))).toBe(SIGN_TOP);
    // The take comes later: until then the person is there.
    const late = { from: 30, frames: 30, split: false };
    expect(signTop(sign, scene({ zoom: 1.9, covers: [late] }))).toBeGreaterThan(0.55);
  });

  it("stays up when it ends before the head, across", () => {
    const wide = scene({ format: "16x9", face: { x: 0.85, y: 0.25 } });
    expect(signTop({ ...sign, text: "1. Tela" }, wide)).toBe(SIGN_TOP);
  });

  it("does not depend on the captions if they are up or off", () => {
    const captions = { show: true, y: 0.2, size: "medium" } as const;
    const up = signTop(sign, scene({ zoom: 1.9, captions }));
    const off = signTop(sign, scene({ zoom: 1.9, captions: { ...captions, show: false } }));
    expect(up).toBe(off);
    expect(up).toBeGreaterThan(0.55);
  });
});
