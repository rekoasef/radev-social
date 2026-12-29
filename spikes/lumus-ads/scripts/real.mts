// Prueba: la tarjeta real de Lumus dentro de Remotion. → out/real/{video.png,clip.mp4}
// pnpm real [--stills 1 4 7]
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { bundle } from "@remotion/bundler";
import { openBrowser, renderMedia, renderStill, selectComposition } from "@remotion/renderer";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const lumus = resolve(process.env.LUMUS_REPO ?? join(root, "../../../Lumus"));
const [flag, ...seconds] = process.argv.slice(2);
const own = (name: string) => join(root, "node_modules", name);

const serveUrl = await bundle({
  entryPoint: join(root, "src/real/entry.tsx"),
  publicDir: join(root, "public"),
  webpackOverride: (config) => ({
    ...config,
    resolve: {
      ...config.resolve,
      alias: {
        ...(config.resolve?.alias as Record<string, string>),
        "@": join(lumus, "src"),
        // Fuera de Next, un link es un <a>.
        "next/link": join(root, "src/real/next-link.tsx"),
        // Un solo React para el video y para los componentes de Lumus.
        react: own("react"),
        "react-dom": own("react-dom"),
      },
    },
  }),
});
const browser = await openBrowser("chrome", {
  chromiumOptions: { flags: { "font-render-hinting": false } },
});
const pick = (id: string) => selectComposition({ serveUrl, id, puppeteerInstance: browser });
const out = (file: string) => join(root, "out/real", file);

await renderStill({
  composition: await pick("compare"),
  serveUrl,
  output: out("video.png"),
  scale: 3,
  puppeteerInstance: browser,
});
const clip = await pick("clip");
if (flag === "--stills") {
  for (const s of seconds) {
    await renderStill({
      composition: clip,
      serveUrl,
      frame: Math.round(Number(s) * 30),
      output: out(`still-${s}.png`),
      scale: 0.5,
      puppeteerInstance: browser,
    });
  }
} else {
  await renderMedia({
    composition: clip,
    serveUrl,
    codec: "h264",
    crf: 19,
    concurrency: 2,
    outputLocation: out("clip.mp4"),
    puppeteerInstance: browser,
  });
}
await browser.close({ silent: true });
console.log("listo");
