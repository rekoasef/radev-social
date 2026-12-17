// Guías (ADR 0041): create one for a brand, change it (a new version), pause it and delete it.
import { BRAND_NAME } from "./env";
import { expect, test } from "./test";

test("una guía de punta a punta", async ({ page, db }) => {
  await page.goto("/guides");
  // The one of the title plate (the empty list has another).
  await page.getByRole("link", { name: "Nueva guía" }).first().click();
  await expect(page).toHaveURL(/\/guides\/new$/);

  await page.getByLabel("Título").fill("Cortes más dinámicos");
  await page.getByLabel("Para qué trabajo").selectOption("camera");
  // The brand of the guide: its chip, which covers the radio (the header has a brand picker too).
  const brand = page.getByRole("radio", { name: BRAND_NAME });
  await page.locator("label", { has: brand }).click();
  await expect(brand).toBeChecked();
  const text = page.locator("textarea[name=content]");
  await text.fill("- Ninguna toma de más de 3 segundos.");
  await page.getByRole("button", { name: "Crear la guía" }).click();

  await expect(page).toHaveURL(/\/guides\/[0-9a-f-]{36}$/);
  await expect(page.locator("h1.plate")).toContainText("Cortes más dinámicos");
  const id = new URL(page.url()).pathname.split("/").at(-1);
  await expect(page.getByText(`de ${BRAND_NAME}`)).toBeVisible();

  // A change is a new version; the old one stays in the history.
  await text.fill("- Ninguna toma de más de 3 segundos.\n- Nunca cortes en el precio.");
  await page.getByRole("button", { name: "Guardar", exact: true }).click();
  await expect(page.locator(`a[href$="?v=1"]`)).toBeVisible();
  const versions = await db.query("select version from guide_versions where guide_id = $1", [id]);
  expect(versions.rows.map((r) => r.version).sort()).toEqual([1, 2]);

  await page.getByRole("button", { name: "Pausar" }).click();
  await expect(page.getByText("Pausada: no la lee ningún pedido.")).toBeVisible();
  const paused = await db.query("select active from guides where id = $1", [id]);
  expect(paused.rows[0].active).toBe(false);

  page.once("dialog", (dialog) => dialog.accept());
  await page.getByRole("button", { name: "Borrar" }).click();
  await expect(page).toHaveURL(/\/guides$/);
  await expect(page.getByText("Cortes más dinámicos")).toHaveCount(0);
  const left = await db.query("select count(*)::int as n from guides where id = $1", [id]);
  expect(left.rows[0].n).toBe(0);
});
