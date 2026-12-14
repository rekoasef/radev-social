import { framePath, sceneFrames } from "@radev/video";
import { describe, expect, it, vi } from "vitest";
import candidatesFixture from "../../../packages/video/test/fixtures/mona-candidates.json";
import scriptFixture from "../../../packages/video/test/fixtures/mona-script.json";
import { drawFrames } from "./frames";

const candidates = structuredClone(candidatesFixture);
const script = structuredClone(scriptFixture) as Parameters<typeof drawFrames>[1];

describe("drawFrames", () => {
  it("draws both formats of every scene the first time", async () => {
    const renderStills = vi.fn(async () => {});
    const result = await drawFrames(
      { renderer: { renderStills }, exists: async () => false, mediaDir: "/m" },
      script,
      candidates,
      ["9x16", "16x9"],
      "archivo",
    );
    expect(result.frames).toHaveLength(script.scenes.length);
    expect(result.drawn).toBe(script.scenes.length * 2);
    const [jobs] = renderStills.mock.calls[0] as unknown as [
      { composition: string; outFile: string }[],
    ];
    expect(jobs[0]).toMatchObject({ composition: "frame" });
    expect(jobs[0]?.outFile).toMatch(/^\/m\/frames\/[0-9a-f]{8}-9x16\.jpg$/);
  });

  it("draws only the video's formats (ADR 0039)", async () => {
    const renderStills = vi.fn(async () => {});
    const result = await drawFrames(
      { renderer: { renderStills }, exists: async () => false, mediaDir: "/m" },
      script,
      candidates,
      ["9x16"],
      "archivo",
    );
    expect(result.drawn).toBe(script.scenes.length);
    expect(result.frames[0]?.files).toEqual({ "9x16": expect.stringMatching(/-9x16\.jpg$/) });
  });

  it("draws every scene again with another style, under another name (ADR 0040)", async () => {
    const have = new Set(sceneFrames(script, candidates).map((f) => framePath(f.key, "9x16")));
    const renderStills = vi.fn(async () => {});
    const deps = {
      renderer: { renderStills },
      exists: async (p: string) => have.has(p),
      mediaDir: "/m",
    };
    expect((await drawFrames(deps, script, candidates, ["9x16"], "archivo")).drawn).toBe(0);
    const other = await drawFrames(deps, script, candidates, ["9x16"], "noticiero");
    expect(other.drawn).toBe(script.scenes.length);
    const [jobs] = renderStills.mock.calls[0] as unknown as [{ props: { style?: string } }[]];
    expect(jobs[0]?.props.style).toBe("noticiero");
  });

  it("draws only what changed, and nothing when nothing did", async () => {
    const first = sceneFrames(script, candidates)[0];
    if (!first) throw new Error("sin escenas");
    const have = new Set(
      sceneFrames(script, candidates)
        .slice(1)
        .flatMap((f) => [framePath(f.key, "9x16"), framePath(f.key, "16x9")]),
    );
    const renderStills = vi.fn(async () => {});
    const deps = {
      renderer: { renderStills },
      exists: async (p: string) => have.has(p),
      mediaDir: "/m",
    };
    expect((await drawFrames(deps, script, candidates, ["9x16", "16x9"], "archivo")).drawn).toBe(2);
    have.add(framePath(first.key, "9x16")).add(framePath(first.key, "16x9"));
    expect((await drawFrames(deps, script, candidates, ["9x16", "16x9"], "archivo")).drawn).toBe(0);
    expect(renderStills).toHaveBeenCalledTimes(1);
  });
});
