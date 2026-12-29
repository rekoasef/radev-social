// Copies the fonts and the orb into public/ (they are not versioned here).
import { copyFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(import.meta.url);
for (const [pkg, file, name] of [
  ["@fontsource-variable/hanken-grotesk", "hanken-grotesk-latin-wght-normal.woff2", "hanken.woff2"],
  ["@fontsource-variable/geist", "geist-latin-wght-normal.woff2", "geist.woff2"],
  ["@fontsource-variable/geist-mono", "geist-mono-latin-wght-normal.woff2", "geist-mono.woff2"],
]) {
  const dir = dirname(require.resolve(`${pkg}/package.json`));
  copyFileSync(join(dir, "files", file), join(root, "public", name));
}
copyFileSync(
  join(root, "../../seeds/brands/lumus/assets/lumus-orb.png"),
  join(root, "public/lumus-orb.png"),
);
console.log("public/ listo");
