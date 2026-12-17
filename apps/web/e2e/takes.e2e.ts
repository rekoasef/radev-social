// The takes editor (ADR 0037 and 0043): its «Color» tool, saved as a new version of the cut.
import { IDS } from "./env";
import { expect, latestDocument, test } from "./test";

test("la herramienta Color guarda el color del corte", async ({ page, db }) => {
  await page.goto(`/edits/${IDS.takesEdit}`);
  await page
    .getByRole("navigation", { name: "Herramientas" })
    .getByRole("button", { name: "Color" })
    .click();
  const cold = page.getByRole("button", { name: "Frío", exact: true }).filter({ visible: true });
  await cold.click();
  await expect(cold).toHaveAttribute("aria-pressed", "true");
  await page
    .getByRole("button", { name: "Guardar", exact: true })
    .filter({ visible: true })
    .click();
  await expect(page.getByText(/Guardado como versión 2/)).toBeVisible();

  const plan = await latestDocument(db, IDS.takesEdit, "plan");
  expect(plan.data.color).toMatchObject({ temperature: -35, whites: 20 });
});
