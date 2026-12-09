import { describe, expect, it } from "vitest";
import {
  type EditProbe,
  frameArgs,
  framePlan,
  parseEditProbe,
  prepareArgs,
  preparedPath,
  proxyPath,
  unusableReason,
} from "./prepare";

// What ffprobe 5.1 (the server) says of an iPhone video in HDR, held vertically.
const iphoneHdr = {
  streams: [
    {
      codec_type: "video",
      width: 3840,
      height: 2160,
      color_transfer: "arib-std-b67",
      side_data_list: [{ side_data_type: "Display Matrix", rotation: -90 }],
    },
    { codec_type: "audio" },
  ],
  format: { duration: "16.033333" },
};

const probe = (over: Partial<EditProbe> = {}): EditProbe => ({
  hasVideo: true,
  hasAudio: true,
  seconds: 10,
  width: 1920,
  height: 1080,
  hdr: false,
  ...over,
});

describe("reading ffprobe", () => {
  it("applies the phone's rotation and sees the HDR", () => {
    expect(parseEditProbe(iphoneHdr)).toEqual({
      hasVideo: true,
      hasAudio: true,
      seconds: 16.033333,
      width: 2160,
      height: 3840,
      hdr: true,
    });
  });

  it("reads the old rotate tag, a photo without duration and an audio", () => {
    const old = {
      streams: [{ codec_type: "video", width: 1920, height: 1080, tags: { rotate: "90" } }],
      format: { duration: "4.0" },
    };
    expect(parseEditProbe(old)).toMatchObject({ width: 1080, height: 1920, hdr: false });
    const photo = { streams: [{ codec_type: "video", width: 4032, height: 3024 }], format: {} };
    expect(parseEditProbe(photo)).toMatchObject({ seconds: null, hasAudio: false });
    const audio = { streams: [{ codec_type: "audio" }], format: { duration: "61.2" } };
    expect(parseEditProbe(audio)).toMatchObject({ hasVideo: false, seconds: 61.2, width: null });
  });

  it("gives up on what it cannot read", () => {
    expect(parseEditProbe(null)).toBeNull();
    expect(parseEditProbe({ streams: [], format: {} })).toBeNull();
    expect(parseEditProbe({ streams: [{ codec_type: "data" }], format: {} })).toBeNull();
  });
});

describe("preparing a file", () => {
  it("tone maps an HDR video once and makes the render's and the editor's copies", () => {
    const args = prepareArgs(
      "video",
      "in.mov",
      { prepared: "render.mp4", proxy: "proxy.mp4" },
      probe({ hdr: true }),
    );
    const graph = args[args.indexOf("-filter_complex") + 1] ?? "";
    expect(graph.match(/tonemap/g)).toHaveLength(1);
    expect(graph.indexOf("scale=")).toBeLessThan(graph.indexOf("tonemap"));
    expect(graph).toContain("split=2[render][edit]");
    expect(graph).toContain("min(1280,iw)");
    const render = args.slice(0, args.indexOf("render.mp4"));
    const proxy = args.slice(args.indexOf("render.mp4"));
    expect(render.slice(render.lastIndexOf("-g"), render.lastIndexOf("-g") + 2)).toEqual([
      "-g",
      "60",
    ]);
    expect(proxy.slice(proxy.indexOf("-g"), proxy.indexOf("-g") + 2)).toEqual(["-g", "15"]);
    expect(args.filter((a) => a === "0:a:0")).toHaveLength(2);
    expect(args).toContain("-color_trc");
    expect(args.at(-1)).toBe("proxy.mp4");
  });

  it("does not tone map a normal video and drops a missing audio", () => {
    const args = prepareArgs(
      "video",
      "in.mp4",
      { prepared: "r.mp4", proxy: "p.mp4" },
      probe({ hasAudio: false }),
    );
    expect(args.join(" ")).not.toContain("tonemap");
    expect(args.filter((a) => a === "-an")).toHaveLength(2);
    expect(args).not.toContain("0:a:0");
  });

  it("refuses a video without the editor's copy", () => {
    expect(() => prepareArgs("video", "in.mp4", { prepared: "r.mp4" }, probe())).toThrow();
  });

  it("makes a photo, a logo and an audio copy", () => {
    expect(prepareArgs("photo", "a.jpg", { prepared: "b.jpg" }, probe())).toContain("-q:v");
    expect(prepareArgs("logo", "a.png", { prepared: "b.png" }, probe()).join(" ")).toContain(
      "min(1024,iw)",
    );
    expect(prepareArgs("music", "a.mp3", { prepared: "b.m4a" }, probe())).toContain("-vn");
  });

  it("names the copies by their short name", () => {
    expect(preparedPath("v2", "video")).toBe("prepared/v2.mp4");
    expect(preparedPath("f1", "photo")).toBe("prepared/f1.jpg");
    expect(preparedPath("logo1", "logo")).toBe("prepared/logo1.png");
    expect(preparedPath("a1", "voice")).toBe("prepared/a1.m4a");
    expect(proxyPath("v2")).toBe("proxy/v2.mp4");
  });

  it("says why a file is no use", () => {
    expect(unusableReason("video", null)).toMatch(/No se pudo leer/);
    expect(unusableReason("video", probe({ seconds: 0.2 }))).toBe("Dura menos de medio segundo.");
    expect(unusableReason("music", probe({ hasAudio: false }))).toBe("No tiene sonido.");
    expect(unusableReason("photo", probe({ hasVideo: false }))).toBe("No tiene imagen.");
    expect(unusableReason("video", probe())).toBeNull();
  });
});

describe("frames for the AI", () => {
  it("looks twice a second at a short take", () => {
    const times = framePlan(7);
    expect(times.slice(0, 3)).toEqual([0.2, 0.7, 1.2]);
    expect(times.at(-1)).toBe(6.7);
  });

  it("spreads them out in a long take, never more than 40", () => {
    const times = framePlan(76);
    expect(times.slice(0, 2)).toEqual([0.2, 4.2]);
    expect(times.length).toBe(19);
    expect(framePlan(20).length).toBeLessThanOrEqual(40);
    expect(framePlan(600).length).toBeLessThanOrEqual(40);
  });

  it("takes one frame of a very short take", () => {
    expect(framePlan(0.2)).toEqual([0]);
  });

  it("seeks before reading, for speed", () => {
    const args = frameArgs("v.mp4", 3.5, "f.jpg");
    expect(args.indexOf("-ss")).toBeLessThan(args.indexOf("-i"));
  });

  it("does not seek at 0: on a photo ffmpeg would skip its only frame and write nothing", () => {
    expect(frameArgs("f1.jpg", 0, "f.jpg")).not.toContain("-ss");
  });
});
