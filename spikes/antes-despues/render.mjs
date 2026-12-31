// Renders the sample: `node render.mjs video` or `node render.mjs stills 10,40,90`.
import { mkdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const worker = join(here, "../../apps/video-worker");
const need = createRequire(join(worker, "package.json"));
const { bundle } = need("@remotion/bundler");
const { renderMedia, renderStill, selectComposition } = need("@remotion/renderer");
const inputProps = JSON.parse(readFileSync(join(here, "out/props.json"), "utf8"));
const serveUrl = await bundle({
  entryPoint: join(here, "src/entry.tsx"),
  publicDir: join(here, "out/public"),
  webpackOverride: (config) => ({
    ...config,
    resolve: {
      ...config.resolve,
      modules: [
        "node_modules",
        join(worker, "node_modules"),
        join(here, "../../packages/video/node_modules"),
      ],
    },
  }),
});
const common = { serveUrl, inputProps, browserExecutable: process.env.CHROME ?? null };
const composition = await selectComposition({ ...common, id: "before-after" });
if (process.argv[2] === "stills") {
  mkdirSync(join(here, "out/stills"), { recursive: true });
  for (const frame of process.argv[3].split(",").map(Number))
    await renderStill({
      ...common,
      composition,
      frame,
      scale: 0.5,
      output: join(here, `out/stills/${String(frame).padStart(3, "0")}.png`),
    });
} else {
  const started = Date.now();
  await renderMedia({
    ...common,
    composition,
    codec: "h264",
    crf: 19,
    concurrency: 3,
    offthreadVideoCacheSizeInBytes: 512 * 1024 * 1024,
    outputLocation: join(here, "out/antes-despues.mp4"),
  });
  console.log("render ms", Date.now() - started);
}
process.exit(0);
