// Every page of the studio opens, signed in, without errors.
import { BRAND_SLUG, IDS } from "./env";
import { expect, test } from "./test";

const PAGES = [
  ["/videos", "Videos"],
  ["/videos/new", "Nuevo video"],
  ["/edits", "Editar mi material"],
  ["/edits/new", "Nueva edición"],
  ["/guides", "Guías"],
  ["/guides/new", "Nueva guía"],
  [`/edits/${IDS.cameraEdit}`, "Prueba a cámara"],
  [`/edits/${IDS.takesEdit}`, "Prueba de tomas"],
  [`/edits/${IDS.scriptEdit}`, "Prueba de guion"],
  [`/brands/${BRAND_SLUG}/identity`, "Identidad visual"],
] as const;

for (const [path, heading] of PAGES) {
  test(`abre ${path}`, async ({ page }) => {
    const response = await page.goto(path);
    expect(response?.status(), "la página respondió").toBeLessThan(400);
    expect(new URL(page.url()).pathname, "no mandó al login").toBe(path);
    // The page's title plate (an editor or a slide may have their own h1).
    await expect(page.locator("h1.plate")).toContainText(heading);
  });
}
