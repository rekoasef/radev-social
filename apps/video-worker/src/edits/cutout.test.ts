import type { CameraVideoProps, Matte } from "@radev/video";
import { describe, expect, it, vi } from "vitest";
import { cutOutForPanel } from "./behind";

// Ten frames of the recording from its frame 100, with the panel down from the third to the eighth.
const props = {
  people: [{ asset: "a1", face: { x: 0.5, y: 0.4, h: 0.2 }, track: null }],
  pieces: [{ from: 0, frames: 10, source: 100, person: 0 }],
  panel: { runs: [{ from: 2, frames: 6 }], scenes: [], chapters: [], masks: null },
} as unknown as CameraVideoProps;

function setup(there: string[] = [], model = true) {
  const files = new Set(there);
  const matte: Matte = { width: 512, height: 896, alpha: new Uint8Array(512 * 896) };
  const ffmpeg = vi.fn(async (_: string[]) => {});
  const deps = {
    log: { info: () => {}, warn: () => {} },
    absolute: (path: string) => path,
    exists: async (path: string) => files.has(path),
    makeDir: async () => {},
    read: async () => new Uint8Array(),
    write: async (path: string) => void files.add(path),
    ffmpeg,
    withCutOut: async (work: (cutOut: unknown) => Promise<unknown>) =>
      work(model ? async () => [matte] : null),
  } as unknown as Parameters<typeof cutOutForPanel>[0];
  const run = (only?: number[]) =>
    cutOutForPanel(deps, {
      props,
      folder: "e1",
      recordings: [{ file: "v.mp4", width: 1080, height: 1920 }],
      only,
    });
  const masks = () => [...files].filter((f) => f.endsWith(".png")).length;
  return { run, ffmpeg, masks };
}

describe("the person cut out for the panel (ADR 0054)", () => {
  it("cuts out only what is under the panel, and once", async () => {
    const { run, ffmpeg, masks } = setup();
    expect((await run()).panel?.masks).toBe("cutout");
    expect(masks()).toBe(6);
    await run();
    expect(ffmpeg).toHaveBeenCalledTimes(1);
  });

  it("cuts out only the frames the check looks at", async () => {
    const { run, masks } = setup();
    await run([0, 4]);
    expect(masks()).toBe(1);
  });

  it("goes on without the cut out when there is no model", async () => {
    expect((await setup([], false).run()).panel?.masks).toBeNull();
  });
});
