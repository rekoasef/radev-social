import type { CameraVideoProps, Matte } from "@radev/video";
import { describe, expect, it, vi } from "vitest";
import { cutOutForPanel, placeTextsBehind } from "./behind";

// Ten frames of the recording from its frame 100, with the panel down from the third to the eighth.
const props = {
  people: [{ asset: "a1", face: { x: 0.5, y: 0.4, h: 0.2 }, track: null }],
  pieces: [{ from: 0, frames: 10, source: 100, person: 0 }],
  panel: { runs: [{ from: 2, frames: 6 }], scenes: [], chapters: [], masks: null },
} as unknown as CameraVideoProps;

function setup(there: string[] = [], model = true) {
  const files = new Map<string, Uint8Array>(there.map((f) => [f, new Uint8Array()]));
  const matte: Matte = { width: 512, height: 896, alpha: new Uint8Array(512 * 896) };
  const ffmpeg = vi.fn(async (_: string[]) => {});
  const deps = {
    log: { info: () => {}, warn: () => {} },
    absolute: (path: string) => path,
    exists: async (path: string) => files.has(path),
    makeDir: async () => {},
    read: async (path: string) => files.get(path) ?? new Uint8Array(),
    write: async (path: string, bytes: Uint8Array) => void files.set(path, bytes),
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
  const masks = () => [...files.keys()].filter((f) => f.endsWith(".png")).length;
  const texts = () =>
    placeTextsBehind(deps, {
      props: {
        ...props,
        behind: [{ text: "Lumus", from: 0, frames: 5, at: 0, top: 0.1, masks: null }],
        type: "impact",
        format: "9x16",
        captions: { settings: { show: false } },
      } as unknown as CameraVideoProps,
      folder: "e1",
      recordings: [{ file: "v.mp4", width: 1080, height: 1920 }],
    });
  return { run, texts, files, ffmpeg, masks };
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

  it("keeps the texts' cut out too: another export only makes what is new", async () => {
    const { run, texts, files, ffmpeg } = setup();
    await texts();
    expect(ffmpeg).toHaveBeenCalledTimes(1);
    expect([...files.keys()].filter((f) => f.endsWith(".matte"))).toHaveLength(5);
    await texts();
    expect(ffmpeg).toHaveBeenCalledTimes(1);
    // The panel, from the frame 2 to the 7: the first three were already cut out.
    await run();
    expect(ffmpeg).toHaveBeenCalledTimes(2);
    expect(ffmpeg.mock.lastCall?.[0]).toEqual(expect.arrayContaining(["-frames:v", "3"]));

    // One that was left half written is made again.
    files.set("e1/cutout/a1/101.matte", new Uint8Array([1, 2]));
    await texts();
    expect(ffmpeg).toHaveBeenCalledTimes(3);
  });
});
