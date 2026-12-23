// «Para publicar» (ADR 0045): the text asked of the AI (queued: there is no worker here), changed by
// hand with the code's warning, the cover from a moment of the video, and all of it in a ZIP.
import { IDS } from "./env";
import { expect, latestDocument, test } from "./test";

const EDIT = `/edits/${IDS.publishEdit}`;
const doc = (over = {}) => ({
  title: "La bolsa que nadie tira",
  description: "La de tela se usa todos los días. Desde 12.500 con tu marca.",
  hashtags: ["#bolsas", "#tela", "#packaging"],
  planVersion: 1,
  request: null,
  cover: null,
  ...over,
});

test("el texto se pide, se cambia a mano, se hace la portada y se baja todo", async ({
  page,
  db,
}) => {
  /** What the worker does when it finishes. */
  const answer = async (version: number, data: unknown) => {
    await db.query(
      "insert into edit_documents (edit_id, kind, version, data, origin) values ($1, 'publish', $2, $3, 'office')",
      [IDS.publishEdit, version, JSON.stringify(data)],
    );
    await db.query("update edits set publish_request = null where id = $1", [IDS.publishEdit]);
  };
  const jobs = async () =>
    (
      await db.query(
        "select count(*)::int as n from pgboss.job where name = 'edit.publish' and data->>'editId' = $1",
        [IDS.publishEdit],
      )
    ).rows[0].n;

  await page.goto(EDIT);
  expect((await page.request.get(`${EDIT}/kit`)).status()).toBe(409);
  await page.getByRole("button", { name: "Escribir el texto" }).click();
  await expect(page.getByText("La IA está escribiendo el texto")).toBeVisible();
  expect(await jobs()).toBe(1);

  await answer(1, doc({ request: "Sin exagerar." }));
  await page.reload();
  const title = page.getByLabel("Título", { exact: true });
  await expect(title).toHaveValue("La bolsa que nadie tira");
  await expect(page.getByText("Le pediste: «Sin exagerar.»")).toBeVisible();
  await expect(page.getByRole("link", { name: "Guardar como guía" })).toHaveAttribute(
    "href",
    new RegExp(`work=package.*brand=${IDS.brand}`),
  );
  await title.fill("El 90 % la tira");
  await expect(page.getByText(/Dice «90»/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Hacer la portada" })).toBeDisabled();
  await title.fill("La bolsa que se queda");
  await page.getByLabel("Hashtags").fill("bolsas, #tela");
  await page.getByRole("button", { name: "Guardar", exact: true }).click();
  await expect(page.getByText("Guardado como versión 2.")).toBeVisible();
  expect((await latestDocument(db, IDS.publishEdit, "publish")).data).toMatchObject({
    title: "La bolsa que se queda",
    hashtags: ["#bolsas", "#tela"],
  });

  await page.getByRole("slider").fill("3.5");
  await page.getByRole("button", { name: "Hacer la portada" }).click();
  await expect(page.getByText("Haciendo la portada")).toBeVisible();
  const asked = await db.query("select publish_request from edits where id = $1", [
    IDS.publishEdit,
  ]);
  expect(asked.rows[0].publish_request).toMatchObject({ what: "cover", second: 3.5 });
  expect(await jobs()).toBe(2);

  const cover = {
    file: "render/portada-e2e.jpg",
    second: 3.5,
    title: "La bolsa que nadie tira",
    planVersion: 1,
  };
  await answer(3, doc({ title: "La bolsa que se queda", cover }));
  await page.reload();
  await expect(page.getByAltText("Portada: La bolsa que nadie tira")).toBeVisible();
  await expect(page.getByText("La portada tiene el título anterior")).toBeVisible();

  await expect(page.getByRole("link", { name: "Descargar todo (ZIP)" })).toBeVisible();
  const zip = await page.request.get(`${EDIT}/kit`);
  expect(zip.headers()["content-type"]).toBe("application/zip");
  const bytes = (await zip.body()).toString("latin1");
  for (const name of ["prueba-para-publicar.mp4", "portada.jpg", "texto.txt"]) {
    expect(bytes).toContain(`prueba-para-publicar/${name}`);
  }
});
