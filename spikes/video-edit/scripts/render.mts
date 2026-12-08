// pnpm render                  → out/casa.mp4
// pnpm render --stills 1 9.5   → frames at those seconds in out/stills/
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { bundle } from "@remotion/bundler";
import { renderMedia, renderStill, selectComposition } from "@remotion/renderer";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const [flag, ...seconds] = process.argv.slice(2);
const serveUrl = await bundle({
  entryPoint: join(root, "src/entry.tsx"),
  publicDir: join(root, "public"),
});
const composition = await selectComposition({ serveUrl, id: "casa" });
if (flag === "--stills") {
  for (const s of seconds) {
    await renderStill({
      composition,
      serveUrl,
      frame: Math.round(Number(s) * 30),
      output: join(root, `out/stills/${s}.jpeg`),
      imageFormat: "jpeg",
      scale: 0.3,
    });
  }
} else {
  await renderMedia({
    composition,
    serveUrl,
    codec: "h264",
    crf: 19,
    concurrency: 4,
    outputLocation: join(root, "out/casa.mp4"),
  });
  console.log("out/casa.mp4");
}
