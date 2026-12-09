import { describe, expect, it } from "vitest";
import { checkEditRender, editDownloadName, editLoudnessArgs } from "./render";

describe("checkEditRender", () => {
  const good = { seconds: 25, width: 1080, height: 1920, bytes: 12_000_000 };

  it("passes a video of the right length and size", () => {
    expect(checkEditRender("9x16", good, 750)).toEqual([]);
  });

  it("marks the wrong length, size or an empty file", () => {
    expect(checkEditRender("9x16", { ...good, seconds: 20 }, 750)).toHaveLength(1);
    expect(checkEditRender("16x9", good, 750)[0]).toContain("1920×1080");
    expect(checkEditRender("9x16", { ...good, bytes: 1000 }, 750)[0]).toContain("vacío");
  });
});

describe("editDownloadName y editLoudnessArgs", () => {
  it("the edit's name without accents or signs", () => {
    expect(editDownloadName("Casa en Ramallo (prueba E2)")).toBe("casa-en-ramallo-prueba-e2.mp4");
    expect(editDownloadName("¡¿?!")).toBe("video.mp4");
  });

  it("only the sound is touched: the image is copied", () => {
    const args = editLoudnessArgs("in.mp4", "out.mp4");
    expect(args).toContain("copy");
    expect(args.join(" ")).toContain("loudnorm=I=-14");
    expect(args.at(-1)).toBe("out.mp4");
  });
});
