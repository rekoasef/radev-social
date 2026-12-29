// La tarjeta de «Comida» tal como la muestra la app LOCAL, y los datos que recibió.
// → out/real/app.png y src/real/budget.generated.json
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const base = process.env.LUMUS_URL ?? "http://localhost:3100";
if (!/^http:\/\/(localhost|127\.0\.0\.1)[:/]/.test(base))
  throw new Error("Solo contra Lumus local");
const root = join(dirname(fileURLToPath(import.meta.url)), "..");
mkdirSync(join(root, "out/real"), { recursive: true });

const browser = await chromium.launch();
const context = await browser.newContext({
  viewport: { width: 390, height: 844 },
  deviceScaleFactor: 3,
  isMobile: true,
  hasTouch: true,
  locale: "es-AR",
  timezoneId: "America/Argentina/Buenos_Aires",
  colorScheme: "dark",
  bypassCSP: true,
});
const page = await context.newPage();
page.setDefaultTimeout(180000);
await page.goto(`${base}/login`, { waitUntil: "networkidle" });
await page.fill("input[type=email]", "tester@lumus.local");
await page.fill("input[type=password]", "lumus-local-1234");
await page.click("button[type=submit]");
await page.waitForURL(/dashboard/, { waitUntil: "commit" });
await context.clearCookies({ name: "lumus_space" });

await page.goto(`${base}/finanzas/presupuestos`, { waitUntil: "networkidle" });
const skip = page.getByRole("button", { name: "Saltar" });
await page.waitForTimeout(2000);
if (await skip.count()) await skip.first().click();

// El mes anterior es el que tiene los gastos completos.
const response = page.waitForResponse((r) => r.url().includes("/api/finance/budgets?"));
await page.getByRole("button", { name: "Mes anterior" }).click();
const data = await (await response).json();
const budget = data.budgets.find((b) => b.category?.name === "Comida");
if (!budget) throw new Error("No está el presupuesto de Comida: ¿se sembraron los datos?");

await page.addStyleTag({ content: "nextjs-portal{display:none!important}" });
const card = page
  .locator("div.lumus-glass", { hasText: `LÍMITE` })
  .filter({ hasText: "Comida" })
  .first();
await card.waitFor();
await page.waitForTimeout(1500);
await card.screenshot({ path: join(root, "out/real/app.png") });
const box = await card.boundingBox();
const today = new Intl.DateTimeFormat("en-CA", {
  timeZone: "America/Argentina/Buenos_Aires",
}).format(new Date());

writeFileSync(
  join(root, "src/real/budget.generated.json"),
  JSON.stringify(
    { budget, month: data.month, year: data.year, today, width: box.width, height: box.height },
    null,
    1,
  ),
);
await browser.close();
console.log(
  `tarjeta de la app: ${box.width}×${box.height}, gastado ${budget.spent} de ${budget.amount}, ${budget.expenses.items.length}/${budget.expenses.count} gastos`,
);
