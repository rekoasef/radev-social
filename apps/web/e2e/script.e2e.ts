// «Guion para grabar» (ADR 0044): asked of the AI (queued: there is no worker here), changed by
// hand with the code's warnings, saved as a version and asked to change again.
import { IDS } from "./env";
import { expect, latestDocument, test } from "./test";

const words = (n: number) => Array.from({ length: n }, () => "remera").join(" ");
const written = {
  seconds: 30,
  request: "Que arranque con el precio.",
  parts: [
    { kind: "hook", text: `Desde 12.500 tenés remeras que no se deforman. ${words(10)}` },
    { kind: "point", text: `La tela es más gruesa y la costura es doble. ${words(20)}` },
    { kind: "point", text: `Te llegan en 15 días a tu casa. ${words(10)}` },
    { kind: "close", text: `Escribinos y te mandamos muestras. ${words(6)}` },
  ],
};

test("el guion se pide, se edita, se guarda y se le piden cambios", async ({ page, db }) => {
  const page_ = `/edits/${IDS.scriptEdit}`;
  await page.goto(page_);
  await expect(page.locator("#script-heading")).toContainText("Guion para grabar");
  await page.getByText("Consejos para grabar").click();
  await expect(page.getByText("Dejá aire arriba de la cabeza")).toBeVisible();

  const thirty = page.getByRole("radio", { name: "30 s" });
  await page.locator("label", { has: thirty }).click();
  await expect(thirty).toBeChecked();
  await page
    .getByLabel("Algo que quieras que tenga (opcional)")
    .fill("Que arranque con el precio.");
  await page.getByRole("button", { name: "Escribir el guion" }).click();
  await expect(page.getByText(/La IA está escribiendo el guion de unos 30 s/)).toBeVisible();

  const asked = await db.query("select script_request from edits where id = $1", [IDS.scriptEdit]);
  const request = asked.rows[0].script_request;
  expect(request).toMatchObject({
    status: "writing",
    seconds: 30,
    note: "Que arranque con el precio.",
  });
  const jobs = await db.query(
    "select data from pgboss.job where name = 'edit.script' and data->>'editId' = $1",
    [IDS.scriptEdit],
  );
  expect(jobs.rows.map((r) => r.data)).toEqual([{ editId: IDS.scriptEdit, at: request.at }]);

  // What the worker saves when it is done (finishEditScript), straight into the database.
  await db.query(
    `insert into edit_documents (edit_id, kind, version, data, origin) values ($1, 'script', 1, $2, 'office')`,
    [IDS.scriptEdit, JSON.stringify(written)],
  );
  await db.query("update edits set script_request = null where id = $1", [IDS.scriptEdit]);
  await page.reload();
  await expect(page.getByLabel("Gancho")).toHaveValue(/^Desde 12\.500 tenés remeras/);
  await expect(page.getByText(/^Unos \d+ s de 30 s/)).toBeVisible();

  // What was asked can become a guide of the same brand (ADR 0041).
  const guide = page.getByRole("link", { name: "Guardar como guía" });
  const href = new URL((await guide.getAttribute("href")) ?? "", page.url());
  expect(Object.fromEntries(href.searchParams)).toEqual({
    work: "recording",
    brand: IDS.brand,
    text: "- Que arranque con el precio.\n",
  });

  // A number that is not in the data: the panel warns, and it can still be saved.
  await page.getByLabel("Punto 1").fill(`El 80 % de las remeras se deforman. ${words(22)}`);
  await expect(page.getByText(/Dice «80», y no está en el pedido/)).toBeVisible();
  await page.getByRole("button", { name: "Guardar", exact: true }).click();
  await expect(page.getByText("Guardado como versión 2.")).toBeVisible();
  const saved = await latestDocument(db, IDS.scriptEdit, "script");
  expect(saved.version).toBe(2);
  expect(saved.data).toMatchObject({ seconds: 30, request: null });
  expect((saved.data.parts as { text: string }[])[1]?.text).toMatch(/^El 80 %/);

  await page.getByLabel(/Qué cambiarle/).fill("Más directo, sin el envío.");
  await page.getByRole("button", { name: "Pedir el cambio" }).click();
  await expect(page.getByText(/La IA está escribiendo el guion/)).toBeVisible();
  const again = await db.query(
    "select count(*)::int as n from pgboss.job where name = 'edit.script' and data->>'editId' = $1",
    [IDS.scriptEdit],
  );
  expect(again.rows[0].n).toBe(2);
});

test("el teleprompter pasa el guion solo, se pausa, se cierra y recuerda la velocidad", async ({
  page,
}) => {
  await page.goto(`/edits/${IDS.scriptEdit}`);
  await page.getByRole("button", { name: "Leer mientras grabo" }).click();
  const prompter = page.getByRole("dialog", { name: "Teleprompter" });
  await expect(prompter).toContainText("Desde 12.500 tenés remeras");
  const text = page.getByTestId("prompter-text");
  const top = () => text.evaluate((element) => element.scrollTop);
  expect(await top()).toBe(0);

  await prompter.getByRole("button", { name: "Más rápido" }).click();
  await expect(page.getByTestId("prompter-speed")).toContainText("×1,1");
  await prompter.getByRole("button", { name: "Empezar" }).click();
  await expect(prompter.getByText("3", { exact: true })).toBeVisible();
  await expect.poll(top, { timeout: 10_000 }).toBeGreaterThan(20);

  await prompter.getByRole("button", { name: "Pausa" }).click();
  const paused = await top();
  await page.waitForTimeout(800);
  expect(await top()).toBe(paused);

  await page.keyboard.press("Escape");
  await expect(prompter).toHaveCount(0);
  await page.getByRole("button", { name: "Leer mientras grabo" }).click();
  await expect(page.getByTestId("prompter-speed")).toContainText("×1,1");
});

test("después de grabar, el guion que se leyó se ve junto al pedido", async ({ page, db }) => {
  await db.query(
    `insert into edit_documents (edit_id, kind, version, data, origin) values ($1, 'script', 1, $2, 'office')`,
    [IDS.cameraEdit, JSON.stringify(written)],
  );
  await page.goto(`/edits/${IDS.cameraEdit}`);
  await expect(page.locator("#script-heading")).toHaveCount(0);
  // Inside the editor, which covers the page.
  await expect(page.getByRole("region", { name: "Línea de tiempo" })).toBeVisible();
  await page.getByText("Tu pedido y tus datos").click();
  await expect(page.getByText("El guion que tenías · 30 s")).toBeVisible();
  await expect(page.getByText(/GANCHO:\s+Desde 12\.500 tenés remeras/)).toBeVisible();
});
