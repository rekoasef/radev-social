// pnpm render [aviso|presupuestos][-reels|-feed]  → out/<name>.mp4 (without a name, the six)
// pnpm render <name> --stills 2 9.5 → frames at those seconds in out/stills/
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { bundle } from "@remotion/bundler";
import { openBrowser, renderMedia, renderStill, selectComposition } from "@remotion/renderer";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const [only, flag, ...seconds] = process.argv.slice(2);
const all = ["aviso", "presupuestos"].flatMap((n) => [n, `${n}-reels`, `${n}-feed`]);
const names = only ? [only] : all;
const serveUrl = await bundle({
  entryPoint: join(root, "src/entry.tsx"),
  publicDir: join(root, "public"),
});
const browser = await openBrowser("chrome", {
  chromiumOptions: { flags: { "font-render-hinting": false } },
});
const pick = (id: string) => selectComposition({ serveUrl, id, puppeteerInstance: browser });
for (const name of names) {
  const composition = await pick(name);
  if (flag === "--stills") {
    for (const s of seconds) {
      await renderStill({
        composition,
        serveUrl,
        frame: Math.round(Number(s) * 30),
        output: join(root, `out/stills/${name}-${s}.jpeg`),
        imageFormat: "jpeg",
        scale: 0.35,
        puppeteerInstance: browser,
      });
    }
    continue;
  }
  await renderMedia({
    composition,
    serveUrl,
    codec: "h264",
    crf: 19,
    concurrency: 2,
    outputLocation: join(root, `out/${name}.mp4`),
    puppeteerInstance: browser,
  });
  // covers only for the organic ones
  if (!name.includes("-")) {
    await renderStill({
      composition: await pick(`cover-${name}`),
      serveUrl,
      output: join(root, `publicar/${name}-portada.png`),
      puppeteerInstance: browser,
    });
  }
  console.log(`${name} listo`);
}
await browser.close({ silent: true });
