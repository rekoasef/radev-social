// Screens of the real app, from a LOCAL Lumus with made-up data (see README.md).
// It never submits a form: the numbers in the videos stay the same.
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const base = process.env.LUMUS_URL ?? "http://localhost:3100";
if (!/^http:\/\/(localhost|127\.0\.0\.1)[:/]/.test(base))
  throw new Error("Solo contra Lumus local");
const out = join(dirname(fileURLToPath(import.meta.url)), "../public");

const browser = await chromium.launch();
const context = await browser.newContext({
  viewport: { width: 390, height: 844 },
  deviceScaleFactor: 3,
  isMobile: true,
  hasTouch: true,
  locale: "es-AR",
  timezoneId: "America/Argentina/Buenos_Aires",
  colorScheme: "dark",
  bypassCSP: true, // the app only allows Supabase in the cloud
});
const page = await context.newPage();
await page.goto(`${base}/login`, { waitUntil: "networkidle", timeout: 180000 });
await page.fill("input[type=email]", "tester@lumus.local");
await page.fill("input[type=password]", "lumus-local-1234"); // the local seed's test user
await page.click("button[type=submit]");
await page.waitForURL(/dashboard/, { timeout: 120000, waitUntil: "commit" });
await context.clearCookies({ name: "lumus_space" }); // personal space

/** Hides what is not part of an ad: dev badge, free-access strip, test business, overdue bills. */
async function clean() {
  await page.addStyleTag({ content: "nextjs-portal{display:none!important}" });
  await page.evaluate(() => {
    const hide = (el) => {
      if (el) el.style.visibility = "hidden";
    };
    for (const el of document.querySelectorAll("div,a,p")) {
      if (
        el.textContent?.trim().startsWith("Acceso gratis") &&
        el.getBoundingClientRect().height < 60
      )
        el.style.display = "none";
    }
    for (const el of document.querySelectorAll("header button")) {
      if (el.textContent?.includes("Bordados")) hide(el.parentElement);
    }
    for (const el of document.querySelectorAll("p,span,div,label")) {
      const own = [...el.childNodes]
        .filter((n) => n.nodeType === 3)
        .map((n) => n.textContent)
        .join("");
      if (/es el pago de un fijo/i.test(own)) {
        let box = el;
        while (box.parentElement && !/Pendiente/.test(box.textContent)) box = box.parentElement;
        box.style.display = "none";
      }
    }
  });
  await page.waitForTimeout(250);
}

async function go(path) {
  await page.goto(base + path, { waitUntil: "networkidle", timeout: 180000 }).catch(() => {});
  await page.waitForTimeout(2500);
  const skip = page.getByRole("button", { name: "Saltar" });
  if (await skip.count()) {
    await skip.first().click();
    await page.waitForTimeout(1200);
  }
  await clean();
}

const shot = async (name) => {
  await clean();
  await page.screenshot({ path: join(out, `${name}.png`) });
};

// The general ad: the month and a new expense.
await go("/finanzas");
await shot("gastos");
await page.getByRole("button", { name: "Cargar gasto" }).click();
await page.waitForTimeout(2000);
await shot("form0");
const amount = page.locator("input[name=amount]");
for (const [i, value] of [
  [1, "4"],
  [2, "45"],
  [3, "4500"],
]) {
  await amount.fill(value);
  await shot(`form${i}`);
}
await page.locator("input[name=description]").fill("Café con Juli");
await shot("form4");
await page.getByRole("button", { name: "Comida", exact: true }).last().click();
await page.waitForTimeout(500);
await shot("form5");

// The budgets ad.
await go("/finanzas/presupuestos");
await shot("p-lista");
await page.getByRole("button", { name: "Nuevo presupuesto" }).click();
await page.waitForTimeout(1500);
await shot("p-form0");
await page.locator("form").getByRole("button", { name: "Comida", exact: true }).click();
await page.waitForTimeout(400);
await shot("p-form1");
for (const [i, value] of [
  [2, "34"],
  [3, "3400"],
  [4, "340000"],
]) {
  await page.locator("form input[name=amount]").fill(value);
  await shot(`p-form${i}`);
}
await browser.close();
console.log("capturas listas");
