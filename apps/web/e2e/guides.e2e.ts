// Guías (ADR 0041): create one for a brand, change it (a new version), pause it and delete it.
import { BRAND_NAME, IDS } from "./env";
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

test("lo que se le pidió a un documental arranca una guía de su marca", async ({ page, db }) => {
  const video = await db.query(
    `insert into videos (brand_id, topic, stage) values ($1, 'Prueba de pedidos', 'approved') returning id`,
    [IDS.brand],
  );
  await db.query(
    `insert into usage_events (video_id, kind, office, quantity, unit, data)
     values ($1, 'return', 'scripting', 1, 'returns', '{"note":"Sin preguntas al final."}')`,
    [video.rows[0].id],
  );
  await page.goto(`/videos/${video.rows[0].id}`);
  await expect(page.getByText("Le pediste: «Sin preguntas al final.»")).toBeVisible();
  await page.getByRole("link", { name: "Guardar como guía" }).click();
  await expect(page).toHaveURL(/\/guides\/new\?/);
  await expect(page.getByLabel("Para qué trabajo")).toHaveValue("script");
  await expect(page.getByRole("radio", { name: BRAND_NAME })).toBeChecked();
  await expect(page.locator("textarea[name=content]")).toHaveValue(/^- Sin preguntas al final\./);
});

test("un pedido redactado como regla vuelve al formulario sin guardarse", async ({ page, db }) => {
  await page.goto("/guides/new?work=camera");
  const text = page.locator("textarea[name=content]");
  await text.fill("quiero que las tomas sean mas cortitas");
  await page.getByRole("button", { name: "Redactar como regla" }).click();
  await expect(page.getByRole("button", { name: "Redactando…" })).toBeDisabled();
  await expect(page.getByRole("button", { name: "Crear la guía" })).toBeDisabled();

  // There is no worker here: the request is queued, and the answer is written by hand.
  // The row is written first and queued a moment later.
  const queued = () =>
    db.query(
      `select d.id, d.work, d.request, d.status from guide_drafts d
       join pgboss.job j on j.name = 'guide.draft' and j.data->>'draftId' = d.id::text
       where d.status = 'queued'`,
    );
  await expect.poll(async () => (await queued()).rows.length).toBe(1);
  const { rows } = await queued();
  expect(rows[0]).toMatchObject({
    work: "camera",
    request: "quiero que las tomas sean mas cortitas",
    status: "queued",
  });
  await db.query(
    "update guide_drafts set status = 'succeeded', title = 'Tomas cortas', content = '- Cortá las tomas antes.' where id = $1",
    [rows[0].id],
  );

  await expect(text).toHaveValue("- Cortá las tomas antes.");
  await expect(page.getByLabel("Título")).toHaveValue("Tomas cortas");
  const saved = await db.query(
    "select count(*)::int as n from guides where title = 'Tomas cortas'",
  );
  expect(saved.rows[0].n).toBe(0);

  await page.getByRole("button", { name: "Volver a mi texto" }).click();
  await expect(text).toHaveValue("quiero que las tomas sean mas cortitas");
});
