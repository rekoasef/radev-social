// Compila los estilos REALES de Lumus (su globals.css con su Tailwind) → src/real/lumus.generated.css
import { readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const lumus = resolve(process.env.LUMUS_REPO ?? join(root, "../../../Lumus"));
const require = createRequire(join(lumus, "package.json"));
const postcss = createRequire(require.resolve("@tailwindcss/postcss"))("postcss");
const tailwind = require("@tailwindcss/postcss");

process.chdir(lumus); // Tailwind busca las clases usadas desde acá
const from = join(lumus, "src/app/globals.css");
const result = await postcss([tailwind()]).process(readFileSync(from, "utf8"), { from });
// El video muestra el celular: sin mouse, así los botones de la tarjeta se ven como en el teléfono.
const css = result.css.replaceAll("(hover: hover)", "(hover: none) and (hover: hover)");
writeFileSync(join(root, "src/real/lumus.generated.css"), css);
console.log(`lumus.generated.css: ${Math.round(css.length / 1024)} KB`);
