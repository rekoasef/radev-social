import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { videoMediaResponse } from "./video-media";

let dir = "";
const previous = process.env.MEDIA_DIR;

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), "media-"));
  process.env.MEDIA_DIR = dir;
  await mkdir(join(dir, "edits/e1/voice/t1"), { recursive: true });
  await writeFile(join(dir, "edits/e1/voice/t1/p01.wav"), Buffer.alloc(1000, 1));
});

afterAll(async () => {
  process.env.MEDIA_DIR = previous;
  await rm(dir, { recursive: true, force: true });
});

describe("videoMediaResponse", () => {
  it("serves an edit's voice (WAV), also in pieces for the player", async () => {
    const whole = await videoMediaResponse(new Request("http://x/"), "edits/e1/voice/t1/p01.wav");
    expect(whole?.status).toBe(200);
    expect(whole?.headers.get("Content-Type")).toBe("audio/wav");
    const piece = await videoMediaResponse(
      new Request("http://x/", { headers: { Range: "bytes=0-99" } }),
      "edits/e1/voice/t1/p01.wav",
    );
    expect(piece?.status).toBe(206);
    expect(piece?.headers.get("Content-Length")).toBe("100");
  });

  it("does not serve a kind of file it does not know", async () => {
    expect(await videoMediaResponse(new Request("http://x/"), "edits/e1/original/a.mov")).toBe(
      undefined,
    );
  });
});
