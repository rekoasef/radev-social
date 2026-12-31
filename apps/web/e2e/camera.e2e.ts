// The on-camera editor (ADR 0042 and 0043): the player loads the recording, the color is chosen,
// saved and kept, it becomes the brand's, and a change is asked of the AI (queued, not run).
import type { Page } from "@playwright/test";
import { BRAND_NAME, BRAND_SLUG, IDS } from "./env";
import { expect, latestDocument, test } from "./test";

const EDIT = `/edits/${IDS.cameraEdit}`;

/** Opens one of the editor's tabs. */
const tab = (page: Page, name: string) =>
  page
    .getByRole("navigation", { name: "Herramientas" })
    .getByRole("button", { name, exact: true })
    .click();

test("el reproductor carga la grabación", async ({ page }) => {
  await page.goto(EDIT);
  await expect
    .poll(() =>
      page.evaluate(() =>
        [...document.querySelectorAll("video")].some((video) => video.readyState >= 2),
      ),
    )
    .toBe(true);
});

test("el color se elige, se guarda y queda", async ({ page, db }) => {
  await page.goto(EDIT);
  await tab(page, "Estilo");
  const warm = page.getByRole("button", { name: "Cálido", exact: true }).filter({ visible: true });
  await warm.click();
  await expect(warm).toHaveAttribute("aria-pressed", "true");
  await page
    .getByRole("button", { name: "Guardar", exact: true })
    .filter({ visible: true })
    .click();
  await expect(page.getByText(/Guardado como versión 2/)).toBeVisible();

  const plan = await latestDocument(db, IDS.cameraEdit, "plan");
  expect(plan.version).toBe(2);
  expect(plan.data.color).toMatchObject({ temperature: 40, saturation: 10, contrast: 5 });

  await page.reload();
  await tab(page, "Estilo");
  await expect(
    page.getByRole("button", { name: "Cálido", exact: true }).filter({ visible: true }),
  ).toHaveAttribute("aria-pressed", "true");
});

test("el color de la edición pasa a ser el de la marca, y se saca", async ({ page, db }) => {
  await page.goto(EDIT);
  await tab(page, "Estilo");
  await expect(page.getByText(`Las ediciones nuevas de ${BRAND_NAME} arrancan con`)).toContainText(
    "como se filmó",
  );
  await page.getByRole("button", { name: `Guardar como el de ${BRAND_NAME}` }).click();
  await expect(page.getByText(`Guardado: las próximas ediciones de ${BRAND_NAME}`)).toBeVisible();
  const saved = await db.query("select footage_color from brands where id = $1", [IDS.brand]);
  expect(saved.rows[0].footage_color).toMatchObject({ temperature: 40 });

  await page.goto(`/brands/${BRAND_SLUG}/identity`);
  const section = page.locator("section", { has: page.locator("#footage-color-heading") });
  await expect(section).toContainText("Cálido");
  const clear = section.getByRole("button", { name: /Sacarlo/ });
  await clear.click();
  // Without a color there is nothing to take away.
  await expect(clear).toHaveCount(0);
  await expect(section).not.toContainText("Cálido");
  const cleared = await db.query("select footage_color from brands where id = $1", [IDS.brand]);
  expect(cleared.rows[0].footage_color).toBeNull();
});

test("una palabra gigante se pone desde el texto, se guarda, y se saca", async ({ page, db }) => {
  await page.goto(EDIT);
  await page.getByRole("button", { name: "tela", exact: true }).click();
  await page.getByRole("button", { name: "Palabra gigante", exact: true }).click();
  const text = page.getByLabel("Qué dice el texto elegido");
  await expect(text).toHaveValue("tela");
  await expect(page.getByText("en el video exportado va detrás")).toBeVisible();
  await text.fill("La tela");
  const save = page.getByRole("button", { name: "Guardar", exact: true }).filter({ visible: true });
  await save.click();
  await expect(page.getByText(/Guardado como versión/)).toBeVisible();
  expect((await latestDocument(db, IDS.cameraEdit, "plan")).data.big).toEqual([
    { at: 3, text: "La tela" },
  ]);

  await page.reload();
  await tab(page, "Textos");
  await page
    .getByRole("button", { name: /La tela/ })
    .filter({ visible: true })
    .first()
    .click();
  await expect(text).toHaveValue("La tela");
  await page.getByRole("button", { name: "Sacar", exact: true }).click();
  await expect(text).toHaveCount(0);
});

test("una toma se pone sobre una palabra, pasa a pantalla partida y se guarda", async ({
  page,
  db,
}) => {
  await page.goto(EDIT);
  await page.getByRole("button", { name: "cortamos", exact: true }).click();
  await page.getByRole("button", { name: "Poner una toma" }).click();
  await page
    .getByRole("region", { name: "Tomas de apoyo" })
    .getByRole("button", { name: /Unas manos cortan tela/ })
    .click();
  // It stays picked: it is changed on the right.
  const split = page.getByLabel(/^Pantalla partida/);
  await expect(split).not.toBeChecked();
  await split.click();
  await expect(split).toBeChecked();
  await page
    .getByRole("button", { name: "Guardar", exact: true })
    .filter({ visible: true })
    .click();
  await expect(page.getByText(/Guardado como versión/)).toBeVisible();
  expect((await latestDocument(db, IDS.cameraEdit, "plan")).data.covers).toMatchObject([
    { first: 2, last: 2, moment: "v2.1", split: true },
  ]);
});

test("el estilo sobrio se elige, el logo se pone en una palabra y se guarda", async ({
  page,
  db,
}) => {
  await page.goto(EDIT);
  await tab(page, "Estilo");
  await expect(page.getByRole("radio", { name: /Con movimiento/ })).toBeChecked();
  await tab(page, "Guion");
  const word = page.getByRole("button", { name: "cortamos", exact: true });
  await word.click();
  const logo = page.getByRole("button", { name: "Logo acá", exact: true });
  await expect(logo).toHaveCount(0);
  await tab(page, "Estilo");
  await page.getByRole("radio", { name: /Sobrio/ }).check();
  await page.getByText("Más", { exact: true }).click();
  await logo.click();
  await tab(page, "Textos");
  await expect(page.getByText("desde «cortamos»")).toBeVisible();
  await page
    .getByRole("button", { name: "Guardar", exact: true })
    .filter({ visible: true })
    .click();
  await expect(page.getByText(/Guardado como versión/)).toBeVisible();
  expect((await latestDocument(db, IDS.cameraEdit, "plan")).data).toMatchObject({
    style: "sober",
    logoAt: 2,
  });

  await page.reload();
  await tab(page, "Estilo");
  await expect(page.getByRole("radio", { name: /Sobrio/ })).toBeChecked();
  await tab(page, "Textos");
  await page.getByRole("button", { name: "Sacar el logo de al lado de la cara" }).click();
  await tab(page, "Estilo");
  // The energetic one (ADR 0049) is chosen the same way.
  await page.getByRole("radio", { name: /Con energía/ }).check();
  await expect(page.getByRole("radio", { name: /Sobrio/ })).not.toBeChecked();
  await tab(page, "Textos");
  await expect(page.getByText("desde «cortamos»")).toHaveCount(0);
});

test("con dos grabaciones, el texto las separa y cada una tiene su cara", async ({ page, db }) => {
  await page.goto(EDIT);
  await expect(page.getByText("Grabación 2 · v3")).toBeVisible();
  await tab(page, "Estilo");
  await page.getByText("Encuadre de la cara").click();
  await expect(page.getByText(/Grabación 2 \(v3\): sin marcar/)).toBeVisible();
  // «Ver» the first phrase of the second one, to mark the face there.
  const line = page.getByRole("listitem").filter({ hasText: "parado" }).last();
  // Marking is on before: the video goes on playing, and a slow click would find another moment.
  await page.getByRole("button", { name: "Marcar dónde está la cara" }).click();
  await tab(page, "Guion");
  await line.getByTitle("Escuchar desde acá").click();
  await page.getByRole("button", { name: "Marcar la cara en este punto" }).click();
  await tab(page, "Estilo");
  await page.getByText("Encuadre de la cara").click();
  await expect(page.getByText("Grabación 2 (v3): cara marcada")).toBeVisible();
  await expect(page.getByText(/Grabación 1 \(v1\): sin marcar/)).toBeVisible();
  await page
    .getByRole("button", { name: "Guardar", exact: true })
    .filter({ visible: true })
    .click();
  await expect(page.getByText(/Guardado como versión/)).toBeVisible();
  const { faces, face } = (await latestDocument(db, IDS.cameraEdit, "plan")).data as {
    faces?: Record<string, unknown>;
    face?: unknown;
  };
  expect(Object.keys(faces ?? {})).toEqual([IDS.cameraSecond]);
  expect(face).toBeUndefined();
});

test("las tipografías se eligen en el video y en la marca (ADR 0047)", async ({ page, db }) => {
  // An edit from before keeps the brand's.
  await page.goto(EDIT);
  await tab(page, "Estilo");
  const types = page.getByLabel("Tipografías del video");
  await expect(types).toHaveValue("brand");
  await types.selectOption("Afiche");
  await expect(page.getByText(/Alta y angosta/)).toBeVisible();
  // And how they come in (ADR 0048).
  const motion = page.getByLabel("Cómo entran los textos");
  await expect(motion).toHaveValue("jump");
  await motion.selectOption("Resaltador");
  await expect(page.getByText(/una franja de color marca el título/)).toBeVisible();
  // And what they sound like (ADR 0050).
  await tab(page, "Audio");
  const kit = page.getByLabel("Juego de efectos");
  await expect(kit).toHaveValue("classic");
  await kit.selectOption("Cine");
  await page
    .getByRole("button", { name: "Guardar", exact: true })
    .filter({ visible: true })
    .click();
  await expect(page.getByText(/Guardado como versión/)).toBeVisible();
  expect((await latestDocument(db, IDS.cameraEdit, "plan")).data).toMatchObject({
    type: "poster",
    motion: "highlight",
    sound: { kit: "film" },
  });
  await page.reload();
  await tab(page, "Estilo");
  await expect(types).toHaveValue("poster");
  await expect(motion).toHaveValue("highlight");
  await tab(page, "Audio");
  await expect(kit).toHaveValue("film");

  await page.goto(`/brands/${BRAND_SLUG}/identity`);
  const brandTypes = page.getByRole("combobox", { name: "Tipografías de los videos" });
  // Nobody fixed them: the AI chooses in each video (ADR 0052).
  await expect(brandTypes).toHaveValue("");
  await brandTypes.selectOption("Elegante");
  await page.getByRole("button", { name: "Guardar las tipografías" }).click();
  await expect(page.getByText("los videos nuevos arrancan con «Elegante»")).toBeVisible();
  const stored = await db.query("select video_type from brands where id = $1", [IDS.brand]);
  expect(stored.rows[0]).toMatchObject({ video_type: "elegant" });
  await brandTypes.selectOption("La IA elige en cada video");
  await page.getByRole("button", { name: "Guardar las tipografías" }).click();
  await expect(page.getByText("la IA elige las tipografías de cada video nuevo")).toBeVisible();
  const back = await db.query("select video_type from brands where id = $1", [IDS.brand]);
  expect(back.rows[0]).toMatchObject({ video_type: null });
});

test("el cierre pasa de la frase de la marca a la de la IA, y vuelve (ADR 0046)", async ({
  page,
  db,
}) => {
  // As a first cut of a brand with a phrase leaves it.
  await db.query(
    `update edit_documents set data = data || $2::jsonb
     where edit_id = $1 and kind = 'plan'
       and version = (select max(version) from edit_documents where edit_id = $1 and kind = 'plan')`,
    [
      IDS.cameraEdit,
      JSON.stringify({
        closing: "Escribinos",
        brandClosing: "Escribinos",
        aiClosing: "Se nota la tela",
      }),
    ],
  );
  await page.goto(EDIT);
  await tab(page, "Textos");
  const field = page.getByLabel("Frase del cierre");
  await expect(field).toHaveValue("Escribinos");
  await expect(page.getByText("Es la frase fija de la marca.")).toBeVisible();
  await page.getByRole("button", { name: "Usar la de la IA: «Se nota la tela»" }).click();
  await expect(field).toHaveValue("Se nota la tela");
  await page
    .getByRole("button", { name: "Guardar", exact: true })
    .filter({ visible: true })
    .click();
  await expect(page.getByText(/Guardado como versión/)).toBeVisible();
  expect((await latestDocument(db, IDS.cameraEdit, "plan")).data).toMatchObject({
    closing: "Se nota la tela",
    brandClosing: "Escribinos",
  });
  await page.getByRole("button", { name: "Usar la de la marca: «Escribinos»" }).click();
  await expect(field).toHaveValue("Escribinos");
});

test("pedirle un cambio a la IA lo deja en la cola", async ({ page, db }) => {
  await page.goto(EDIT);
  await tab(page, "IA");
  await page
    .getByLabel("Pedirle cambios a la IA")
    .filter({ visible: true })
    .fill("Más corto, que arranque con la tela.");
  await page.getByRole("button", { name: "Pedir el cambio" }).filter({ visible: true }).click();
  await expect(page.getByText(/La IA está mirando las tomas/)).toBeVisible();
  const jobs = await db.query(
    "select data from pgboss.job where name = 'edit.plan' and data->>'editId' = $1",
    [IDS.cameraEdit],
  );
  expect(jobs.rows).toHaveLength(1);
  const edit = await db.query("select stage, note from edits where id = $1", [IDS.cameraEdit]);
  expect(edit.rows[0]).toMatchObject({
    stage: "planning",
    note: "Más corto, que arranque con la tela.",
  });
});

test("el corte en chequeo se puede no esperar, y su informe se lee en el editor (ADR 0051)", async ({
  page,
  db,
}) => {
  // There is no worker here: the stage and the report are written by hand.
  const at = (stage: string) =>
    db.query("update edits set stage = $2, note = null where id = $1", [IDS.cameraEdit, stage]);
  const { version } = await latestDocument(db, IDS.cameraEdit, "plan");
  await at("checking");
  await page.goto(EDIT);
  await expect(page.getByText(/El corte está listo y se está chequeando/)).toBeVisible();
  await page.getByRole("button", { name: "No esperar y abrir el editor" }).click();
  await tab(page, "IA");
  await expect(page.getByLabel("Pedirle cambios a la IA")).toBeVisible();
  const edit = await db.query("select stage from edits where id = $1", [IDS.cameraEdit]);
  expect(edit.rows[0].stage).toBe("editing");
  await expect(page.getByRole("heading", { name: "Chequeo" })).toHaveCount(0);

  const problem = {
    office: "image",
    second: 2,
    what: "El cartel tapa la boca.",
    fix: "Sacalo.",
    serious: true,
  };
  const report = (planVersion: number) => ({
    planVersion,
    round: 3,
    done: ["image"],
    problems: [problem],
    verdict: "pass",
  });
  const save = (n: number, planVersion: number) =>
    db.query(
      `insert into edit_documents (edit_id, kind, version, data, origin)
       values ($1, 'check', $2, $3, 'office')`,
      [IDS.cameraEdit, n, JSON.stringify(report(planVersion))],
    );
  await save(1, version);
  await page.reload();
  await tab(page, "IA");
  const box = page.locator("section", { has: page.locator("#review-report-heading") }).last();
  await expect(box).toContainText("La IA corrigió su corte 2 veces");
  await expect(box).toContainText("El cartel tapa la boca.");
  await expect(box).toContainText("Sin chequear: Sonido.");
  // The report of another cut is not this one's.
  await save(2, version + 1);
  await page.reload();
  await tab(page, "IA");
  await expect(page.getByLabel("Pedirle cambios a la IA")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Chequeo" })).toHaveCount(0);
});

test("la frase fija del cierre se guarda en la marca, y se vacía (ADR 0046)", async ({
  page,
  db,
}) => {
  const stored = async () =>
    (await db.query("select video_closing from brands where id = $1", [IDS.brand])).rows[0]
      .video_closing;
  await page.goto(`/brands/${BRAND_SLUG}/identity`);
  const phrase = page.getByLabel("Frase de la placa final");
  const save = page.getByRole("button", { name: "Guardar la frase" });
  await phrase.fill("  Escribinos por  WhatsApp ");
  await save.click();
  await expect(page.getByText("los videos nuevos terminan con esta frase")).toBeVisible();
  expect(await stored()).toBe("Escribinos por WhatsApp");
  await phrase.fill("");
  await save.click();
  await expect(page.getByText("la frase la propone la IA en cada video")).toBeVisible();
  expect(await stored()).toBeNull();
});

test("el corte dice por qué arrancó con ese look, y qué se cambió (ADR 0052)", async ({
  page,
  db,
}) => {
  // An edit from before has none.
  await page.goto(EDIT);
  await tab(page, "Estilo");
  await expect(page.getByLabel("Tipografías del video")).toBeVisible();
  await expect(page.getByText("Por qué la IA eligió este estilo")).toHaveCount(0);

  const { version, data } = await latestDocument(db, IDS.cameraEdit, "plan");
  const look = {
    style: "sober",
    type: "editorial",
    motion: "letters",
    kit: "film",
    transition: "band",
    movement: "tilt",
    track: "calm",
  };
  await db.query(
    `insert into edit_documents (edit_id, kind, version, data, origin)
     values ($1, 'plan', $2, $3, 'office')`,
    [
      IDS.cameraEdit,
      version + 1,
      JSON.stringify({
        ...data,
        style: look.style,
        type: look.type,
        motion: look.motion,
        transition: look.transition,
        movement: look.movement,
        sound: {
          beatAt: null,
          silence: null,
          music: true,
          volume: 0.5,
          effects: true,
          takes: true,
          kit: look.kit,
          track: look.track,
        },
        look: { ...look, why: "Habla despacio y muestra las costuras de cerca." },
      }),
    ],
  );
  await page.reload();
  await tab(page, "Estilo");
  await page.getByText("Por qué la IA eligió este estilo").click();
  await expect(page.getByText("Habla despacio y muestra las costuras de cerca.")).toBeVisible();
  await expect(
    page.getByText(
      "Arrancó con: Sobrio · Editorial · Letra por letra · Cine · Franja de color · Inclinada · Tranquila.",
    ),
  ).toBeVisible();
  await page.getByLabel("Tipografías del video").selectOption("Afiche");
  await expect(page.getByText("Cambiaste: Editorial.")).toBeVisible();
  await tab(page, "Efectos");
  const transition = page.getByLabel("Transición del video");
  await expect(transition).toHaveValue("band");
  await transition.selectOption("Sin transición");
  const movement = page.getByLabel("Movimiento de cámara del video");
  await expect(movement).toHaveValue("tilt");
  await movement.selectOption("Paneo");
  await tab(page, "Audio");
  const track = page.getByLabel("Tema", { exact: true });
  await expect(track).toHaveValue("calm");
  await track.selectOption("Suspenso");
  await tab(page, "Estilo");
  await page.getByText("Por qué la IA eligió este estilo").click();
  await expect(
    page.getByText("Cambiaste: Editorial, Franja de color, Inclinada, Tranquila."),
  ).toBeVisible();
});

test("las decisiones de cámara de la IA se ven con su motivo y se corrigen (ADR 0053)", async ({
  page,
  db,
}) => {
  const { version, data } = await latestDocument(db, IDS.cameraEdit, "plan");
  const pieces = data.pieces as { first: number; last: number }[];
  const at = pieces[0]?.first ?? 0;
  const move = { at, zoom: 1.4, arrive: "cut", until: null, point: null, feel: "still" };
  await db.query(
    `insert into edit_documents (edit_id, kind, version, data, origin)
     values ($1, 'plan', $2, $3, 'office')`,
    [
      IDS.cameraEdit,
      version + 1,
      JSON.stringify({ ...data, camera: [{ ...move, why: "Acá da el dato." }] }),
    ],
  );
  await page.goto(EDIT);
  await tab(page, "Efectos");
  await page
    .getByRole("button", { name: /Cámara 1,4×/ })
    .filter({ visible: true })
    .first()
    .click();
  await expect(page.getByText("Acá da el dato.")).toBeVisible();
  await expect(page.getByLabel("Movimiento de cámara del video")).toHaveCount(0);
  await page.getByLabel(/^Cómo llega en/).selectOption("De a poco");
  await page.getByLabel("Qué tan cerca").fill("120");
  await page.getByRole("button", { name: "Guardar", exact: true }).click();
  await expect(page.getByText(/Guardado como versión/)).toBeVisible();
  expect((await latestDocument(db, IDS.cameraEdit, "plan")).data).toMatchObject({
    camera: [{ at, zoom: 1.2, arrive: "slow", why: "Acá da el dato." }],
  });
  await page.getByRole("button", { name: /^Sacar la cámara en/ }).click();
  await expect(page.getByLabel("Qué tan cerca")).toHaveCount(0);
  // And one is added where the cursor is.
  await page.getByRole("button", { name: "Agregar: cámara cerca" }).click();
  await expect(page.getByLabel("Qué tan cerca")).toHaveValue("130");
});

test("las transiciones y los efectos se ven uno por uno y se corrigen (ADR 0053)", async ({
  page,
  db,
}) => {
  const { version, data } = await latestDocument(db, IDS.cameraEdit, "plan");
  const pieces = data.pieces as { first: number; last: number }[];
  const at = pieces[1]?.first ?? 0;
  await db.query(
    `insert into edit_documents (edit_id, kind, version, data, origin)
     values ($1, 'plan', $2, $3, 'office')`,
    [
      IDS.cameraEdit,
      version + 1,
      JSON.stringify({ ...data, effects: [{ at, kind: "zoom", why: "Acá cambia de tema." }] }),
    ],
  );
  await page.goto(EDIT);
  await tab(page, "Efectos");
  await page
    .getByRole("region", { name: "Efectos" })
    .getByRole("button", { name: /Acercamiento|Zoom/i })
    .first()
    .click();
  await expect(page.getByText("Acá cambia de tema.")).toBeVisible();
  await expect(page.getByLabel("Transición del video")).toHaveCount(0);
  await page.getByLabel(/^Efecto en/).selectOption("Desenfoque");
  await page.getByRole("button", { name: "Guardar", exact: true }).click();
  await expect(page.getByText(/Guardado como versión/)).toBeVisible();
  expect((await latestDocument(db, IDS.cameraEdit, "plan")).data).toMatchObject({
    effects: [{ at, kind: "blur" }],
  });
  await page.getByRole("button", { name: /^Sacar el efecto en/ }).click();
  await expect(page.getByLabel(/^Efecto en/)).toHaveCount(0);
  // From the library, a transition finds the nearest cut.
  await page.getByRole("button", { name: "Agregar: Desenfoque" }).click();
  await expect(page.getByLabel(/^Efecto en/)).toHaveValue("blur");
});

test("un texto libre se pone desde una palabra, se ubica y se guarda (ADR 0053)", async ({
  page,
  db,
}) => {
  const { data } = await latestDocument(db, IDS.cameraEdit, "plan");
  const at = (data.pieces as { first: number }[])[0]?.first ?? 0;
  await page.goto(EDIT);
  await page.getByRole("button", { name: "cortamos", exact: true }).click();
  await page.getByRole("button", { name: "Texto acá" }).click();
  await page.getByLabel(/^Qué dice el texto en/).fill("Gastos claros");
  await page.getByLabel("De izquierda a derecha").fill("20");
  await page.getByLabel(/^Tamaño del texto en/).selectOption("Grande");
  await page.getByRole("button", { name: "Guardar", exact: true }).click();
  await expect(page.getByText(/Guardado como versión/)).toBeVisible();
  const saved = (await latestDocument(db, IDS.cameraEdit, "plan")).data as {
    labels: { at: number; text: string; x: number; size: string }[];
  };
  expect(saved.labels).toMatchObject([{ text: "Gastos claros", x: 0.2, size: "large" }]);
  expect(saved.labels[0]?.at).toBeGreaterThanOrEqual(at);
  await page.getByRole("button", { name: /^Sacar el texto en/ }).click();
  await expect(page.getByLabel(/^Qué dice el texto en/)).toHaveCount(0);
});

test("un gráfico de la IA se ve en el video, se le cambia un texto y se saca (ADR 0053)", async ({
  page,
  db,
}) => {
  const { version, data } = await latestDocument(db, IDS.cameraEdit, "plan");
  const piece = (data.pieces as { first: number; last: number }[])[0];
  const still = {
    enter: { on: null, after: 0, how: "fade" },
    exit: null,
    moves: [],
    loop: "none",
  };
  const title = { x: 500, y: 200, size: 120, align: "middle", color: "white", face: "title" };
  const graphic = {
    at: piece?.first ?? 0,
    until: piece?.last ?? 0,
    x: 0.5,
    y: 0.12,
    width: 0.5,
    ratio: 0.4,
    shows: "Una palabra.",
    why: "Se entiende mejor viéndolo.",
    design: {
      panel: "dark",
      elements: [{ kind: "text", text: "Tela", count: false, ...title, ...still }],
    },
  };
  await db.query(
    `insert into edit_documents (edit_id, kind, version, data, origin)
     values ($1, 'plan', $2, $3, 'office')`,
    [IDS.cameraEdit, version + 1, JSON.stringify({ ...data, hook: null, graphics: [graphic] })],
  );
  await page.goto(EDIT);
  const timeline = page.getByRole("region", { name: "Línea de tiempo" });
  await timeline.getByRole("button", { name: /^Gráfico: / }).click();
  await expect(page.locator("svg text", { hasText: "Tela" })).toBeVisible();
  await page.getByLabel(/^Texto 1 del gráfico/).fill("Tela nueva");
  await page.getByRole("button", { name: "Guardar", exact: true }).click();
  await expect(page.getByText(/Guardado como versión/)).toBeVisible();
  expect((await latestDocument(db, IDS.cameraEdit, "plan")).data).toMatchObject({
    graphics: [{ design: { elements: [{ text: "Tela nueva" }] } }],
  });
  await page.getByRole("button", { name: /^Sacar el gráfico en/ }).click();
  await expect(timeline.getByRole("button", { name: /^Gráfico: / })).toHaveCount(0);
});

test("la línea de tiempo: un texto se suma, se arrastra a otra palabra, se estira y se saca", async ({
  page,
  db,
}) => {
  const plan = async () =>
    (await latestDocument(db, IDS.cameraEdit, "plan")).data as {
      labels?: { at: number; until: number | null; text: string }[];
      pieces: { first: number; last: number }[];
    };
  const save = async () => {
    await page.getByRole("button", { name: "Guardar", exact: true }).click();
    await expect(page.getByText("Cambios sin guardar")).toHaveCount(0);
  };
  await page.goto(EDIT);
  const timeline = page.getByRole("region", { name: "Línea de tiempo" });
  await expect(timeline.getByRole("button", { name: /^Corte 1:/ })).toBeVisible();

  await timeline.getByRole("button", { name: "+ Texto" }).click();
  const text = timeline.getByRole("button", { name: /^Texto: (Tu texto|En la línea)/ });
  await expect(text).toHaveAttribute("aria-pressed", "true");
  await page.getByLabel(/^Qué dice el texto en/).fill("En la línea");
  await save();
  const mine = async () => (await plan()).labels?.find((l) => l.text === "En la línea");
  const added = await mine();
  expect(added).toBeDefined();

  const drag = async (x: number, y: number, by: number) => {
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + by / 2, y, { steps: 3 });
    await page.mouse.move(x + by, y, { steps: 3 });
    await page.mouse.up();
  };
  let box = await text.boundingBox();
  if (!box) throw new Error("no text on the timeline");
  await drag(box.x + 6, box.y + 8, 250);
  await save();
  const moved = await mine();
  expect(moved?.at).toBeGreaterThan(added?.at ?? 0);
  expect(moved?.until).toBeNull();

  // With the keyboard, a word back.
  await text.press("ArrowLeft");
  box = await text.boundingBox();
  if (!box) throw new Error("no text on the timeline");
  await drag(box.x + box.width - 3, box.y + 8, 120);
  await save();
  const longer = await mine();
  expect(longer?.at).toBeLessThan(moved?.at ?? 0);
  expect(longer?.until).toBeGreaterThanOrEqual(longer?.at ?? 0);

  await text.press("Delete");
  await expect(text).toHaveCount(0);

  // The edge of a piece leaves whole words out, and one step back brings them back.
  const before = (await plan()).pieces;
  const piece = timeline.getByRole("button", { name: /^Corte 1:/ });
  const cut = await piece.boundingBox();
  if (!cut) throw new Error("no piece on the timeline");
  await drag(cut.x + cut.width - 3, cut.y + 20, -cut.width / 2);
  await save();
  const after = (await plan()).pieces;
  expect(after[0]?.last).toBeLessThan(before[0]?.last ?? 0);
  await page.getByRole("button", { name: "Deshacer" }).click();
  await save();
  expect((await plan()).pieces).toEqual(before);
});

test("el editor ocupa la pantalla: se suma una toma y un texto se arrastra sobre el video", async ({
  page,
  db,
}) => {
  await page.goto(EDIT);
  await page.getByRole("button", { name: "cortamos", exact: true }).click();
  await tab(page, "Material");
  await page.getByRole("button", { name: /^Poner la toma v2/ }).click();
  await expect(page.getByRole("button", { name: "Sacar la toma" })).toBeVisible();
  await page.getByRole("button", { name: "Sacar la toma" }).click();

  await tab(page, "Textos");
  await page.getByRole("button", { name: "Agregar: Texto libre" }).click();
  const handle = page.getByRole("button", { name: "Mover el texto sobre el video" });
  const box = await handle.boundingBox();
  const frame = await page.locator(".__remotion-player").first().boundingBox();
  if (!box || !frame) throw new Error("no text on the video");
  await page.mouse.move(box.x + 10, box.y + 10);
  await page.mouse.down();
  await page.mouse.move(box.x + 10, box.y + 60, { steps: 4 });
  await page.mouse.up();
  await page.getByRole("button", { name: "Guardar", exact: true }).click();
  await expect(page.getByText(/Guardado como versión/)).toBeVisible();
  const { labels } = (await latestDocument(db, IDS.cameraEdit, "plan")).data as {
    labels: { x: number; y: number }[];
  };
  // It moved down, and only down, from where it was drawn.
  const across = (box.x + box.width / 2 - frame.x) / frame.width;
  const down = (box.y + box.height / 2 - frame.y) / frame.height;
  expect(labels.at(-1)?.x).toBeCloseTo(across, 1);
  expect(labels.at(-1)?.y).toBeGreaterThan(down + 0.05);

  // Space plays, wherever the last click was.
  await page.keyboard.press("Escape");
  await page.keyboard.press("Space");
  await expect
    .poll(() => page.evaluate(() => [...document.querySelectorAll("video")].some((v) => !v.paused)))
    .toBe(true);
});

test("al saltar a un corte no se ve negro: la grabación está en memoria y queda la última imagen", async ({
  page,
}) => {
  await page.goto(EDIT);
  const player = page.locator(".__remotion-player").first();
  // Once it came, the cuts open it from the browser and ask the server for nothing.
  await expect(player.locator("video").first()).toHaveAttribute("src", /^blob:/);
  let asked = 0;
  page.on("request", (request) => {
    if (request.url().includes("/proxy/")) asked++;
  });
  await page.getByRole("button", { name: "parado", exact: true }).click();
  // Under the pieces, the picture that was being seen.
  await expect
    .poll(() =>
      player.locator("canvas").evaluate((canvas: HTMLCanvasElement) => {
        const pixel = canvas.getContext("2d")?.getImageData(canvas.width >> 1, 9, 1, 1).data;
        return canvas.width > 1 && pixel !== undefined && pixel[3] === 255;
      }),
    )
    .toBe(true);
  expect(asked).toBe(0);
});

test("el panel: se suma una escena, se cambia y se saca; el cierre pasa sobre la persona (ADR 0054)", async ({
  page,
  db,
}) => {
  const plan = async () =>
    (await latestDocument(db, IDS.cameraEdit, "plan")).data as {
      panel?: { scenes: { kind: string; title: string; items: { text: string }[] }[] } | null;
      closingOver?: boolean;
    };
  const save = async () => {
    await page.getByRole("button", { name: "Guardar", exact: true }).click();
    await expect(page.getByText("Cambios sin guardar")).toHaveCount(0);
  };
  await page.goto(EDIT);
  await tab(page, "Panel");
  await page.getByRole("button", { name: "Agregar: Tarjetas" }).click();
  await page.getByLabel("Texto 1", { exact: true }).fill("La tela");
  await page.getByLabel("Ícono 1").selectOption("scissors");
  await page.getByLabel("Renglón de arriba").fill("Cómo se hace");
  await save();
  const made = (await plan()).panel?.scenes ?? [];
  expect(made).toHaveLength(1);
  expect(made[0]).toMatchObject({ kind: "cards", title: "Cómo se hace" });
  expect(made[0]?.items[0]).toMatchObject({ text: "La tela", icon: "scissors" });

  const timeline = page.getByRole("region", { name: "Línea de tiempo" });
  const block = timeline.getByRole("button", { name: /Panel: Cómo se hace/ });
  await expect(block).toBeVisible();
  await page.getByLabel("Cómo se ve la escena").selectOption("list");
  await page.getByRole("button", { name: "Sacar la escena" }).click();
  await expect(block).toHaveCount(0);

  await tab(page, "Textos");
  await page.getByLabel("Frase del cierre").fill("Seguime");
  await page.getByLabel("Sobre vos, mientras terminás de hablar").check();
  await save();
  const after = await plan();
  expect(after.panel?.scenes).toEqual([]);
  expect(after.closingOver).toBe(true);
});

test("lo que la IA pidió mostrar se sube desde el editor y entra solo en el panel (ADR 0054)", async ({
  page,
  db,
}) => {
  const what = "Una captura del editor con los subtítulos";
  await db.query(
    `update edit_documents set data = data || $2::jsonb
     where edit_id = $1 and kind = 'plan'
       and version = (select max(version) from edit_documents where edit_id = $1 and kind = 'plan')`,
    [
      IDS.cameraEdit,
      JSON.stringify({ panel: null, asks: [{ at: 2, until: 3, what, frame: "window" }] }),
    ],
  );
  await page.goto(EDIT);
  await tab(page, "Panel");
  const inPanel = page.getByRole("button", { name: `Subir: ${what}` });
  const choosing = page.waitForEvent("filechooser");
  await inPanel.click();
  const pixel =
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
  await (await choosing).setFiles({
    name: "editor.png",
    mimeType: "image/png",
    buffer: Buffer.from(pixel, "base64"),
  });
  // The first time, the server still has to compile the upload's routes.
  await expect(page.getByText("Preparándola…")).toBeVisible({ timeout: 90_000 });

  // The worker's part (it does not run here): the file ready and among what can be shown.
  const { rows } = await db.query(
    "select id, ref, file from edit_assets where edit_id = $1 and original_name = 'editor.png'",
    [IDS.cameraEdit],
  );
  const { id, ref, file } = rows[0];
  await db.query(
    "update edit_assets set prepared_file = $2, prepared_at = now(), width = 1600, height = 900 where id = $1",
    [id, file],
  );
  const { version, data } = await latestDocument(db, IDS.cameraEdit, "catalog");
  const catalog = data as { clips: unknown[]; moments: unknown[] };
  const moment = { id: `${ref}.1`, clip: ref, from: 0, to: 0, shows: what };
  await db.query(
    `insert into edit_documents (edit_id, kind, version, data, origin)
     values ($1, 'catalog', $2, $3, 'operator')`,
    [
      IDS.cameraEdit,
      version + 1,
      JSON.stringify({
        clips: [...catalog.clips, { assetId: id, ref, seconds: null }],
        moments: [...catalog.moments, { ...moment, goesWith: [], steady: true, focus: "center" }],
      }),
    ],
  );

  await expect(page.getByText("La imagen ya está en el panel.")).toBeVisible();
  await expect(page.getByRole("button", { name: `Subir: ${what}` })).toHaveCount(0);
  await page.getByRole("button", { name: "Guardar", exact: true }).click();
  await expect(page.getByText("Cambios sin guardar")).toHaveCount(0);
  const saved = (await latestDocument(db, IDS.cameraEdit, "plan")).data as {
    asks: unknown[];
    panel: { scenes: { kind: string; at: number; items: { photo: { asset: string } }[] }[] };
  };
  expect(saved.asks).toEqual([]);
  expect(saved.panel.scenes).toMatchObject([
    { kind: "show", at: 2, frame: "window", items: [{ photo: { asset: ref } }] },
  ]);
});

test("el comienzo se elige entre los que propuso la IA (ADR 0054)", async ({ page, db }) => {
  const openings = [
    { text: "Así se corta tela", why: "" },
    { text: "Nadie te muestra esto", why: "Da intriga" },
  ];
  await db.query(
    `update edit_documents set data = data || $2::jsonb
     where edit_id = $1 and kind = 'plan'
       and version = (select max(version) from edit_documents where edit_id = $1 and kind = 'plan')`,
    [IDS.cameraEdit, JSON.stringify({ hook: openings[0]?.text, openings })],
  );
  await page.goto(EDIT);
  await tab(page, "Textos");
  await expect(
    page.getByRole("button", { name: "Así se corta tela", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
  const other = page.getByRole("button", { name: "Nadie te muestra esto Da intriga" });
  await other.click();
  await expect(other).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByLabel("Texto del comienzo")).toHaveValue("Nadie te muestra esto");
  await page.getByRole("button", { name: "Guardar", exact: true }).click();
  await expect(page.getByText("Cambios sin guardar")).toHaveCount(0);
  const saved = (await latestDocument(db, IDS.cameraEdit, "plan")).data;
  expect(saved).toMatchObject({ hook: "Nadie te muestra esto", openings });
});

test("el estilo de un video queda fijo para la marca, y se saca (ADR 0054)", async ({
  page,
  db,
}) => {
  await page.goto(EDIT);
  await tab(page, "Estilo");
  await page.getByRole("button", { name: `Usar este estilo siempre en ${BRAND_NAME}` }).click();
  await expect(page.getByText("Guardado: los próximos videos de")).toBeVisible();
  const look = async () =>
    (await db.query("select video_look from brands where id = $1", [IDS.brand])).rows[0].video_look;
  // The one the video has now: other tests may have changed it.
  const plan = (await latestDocument(db, IDS.cameraEdit, "plan")).data as {
    style?: string;
    sound?: { track?: string };
  };
  expect(await look()).toMatchObject({
    style: plan.style ?? "lively",
    track: plan.sound?.track ?? "groove",
  });

  await page.goto(`/brands/${BRAND_SLUG}/identity`);
  const section = page.locator("section", { has: page.locator("#video-look-heading") });
  await expect(section).toContainText("música");

  await page.goto(EDIT);
  await tab(page, "Estilo");
  await page.getByRole("button", { name: "Que elija la IA" }).click();
  await expect(page.getByText("Listo: la IA vuelve a elegir en cada video.")).toBeVisible();
  expect(await look()).toBeNull();
});

test("al exportar se elige también el antes y después, y se ven los dos", async ({ page, db }) => {
  await page.goto(EDIT);
  const open = page.getByRole("button", { name: "Exportar", exact: true });
  const form = page.getByRole("form", { name: "Exportar" });
  await open.click();
  await expect(form.getByLabel("Primera línea")).toHaveCount(0);
  await form.getByRole("checkbox", { name: /También el antes y después/ }).check();
  await expect(form.getByLabel("Primera línea")).toHaveValue("Lo grabé así");
  await form.getByLabel(/Llamado a la acción/).fill("Comentá TELA");
  const { version } = await latestDocument(db, IDS.cameraEdit, "plan");
  // The sample is 8 seconds long: refused, and what was chosen is still there.
  await form.getByRole("button", { name: "Exportar los dos" }).click();
  await expect(form.getByRole("alert")).toContainText("tiene que durar entre 10");
  await expect(form.getByRole("checkbox", { name: /También el antes y después/ })).toBeChecked();
  const short = (await latestDocument(db, IDS.cameraEdit, "transcript")).data as {
    phrases: { end: number; words: { end: number }[] }[];
  };
  const heard = (data: unknown) =>
    db.query("update edit_documents set data = $2 where edit_id = $1 and kind = 'transcript'", [
      IDS.cameraEdit,
      JSON.stringify(data),
    ]);
  const long = structuredClone(short);
  for (const phrase of long.phrases.slice(1, 2)) {
    phrase.end = 11.6;
    for (const word of phrase.words.slice(-1)) word.end = 11.6;
  }
  await heard(long);
  await form.getByRole("button", { name: "Exportar los dos" }).click();
  await expect(page.getByText(/Renderizando el video final/)).toBeVisible();

  // The choice stays in the cut: a retry of the render finds it there.
  const plan = await latestDocument(db, IDS.cameraEdit, "plan");
  expect(plan.version).toBe(version + 1);
  const chosen = { top: "Lo grabé así", bottom: "y quedó así", call: "Comentá TELA" };
  expect(plan.data.beforeAfter).toEqual(chosen);

  // The worker's part, by hand.
  const stage = (to: string) =>
    db.query("update edits set stage = $2 where id = $1", [IDS.cameraEdit, to]);
  await db.query(
    `insert into edit_documents (edit_id, kind, version, data, origin)
     values ($1, 'render', 1, $2, 'office')`,
    [
      IDS.cameraEdit,
      JSON.stringify({
        file: "render/video.mp4",
        seconds: 6,
        bytes: 1000,
        width: 1080,
        height: 1920,
        renderMs: 1,
        planVersion: plan.version,
        voiceVersion: null,
        beforeAfter: { file: "render/antes-despues.mp4", bytes: 1000 },
      }),
    ],
  );
  await stage("in_review");
  await page.goto(EDIT);
  await expect(page.getByRole("heading", { name: "Antes y después" })).toBeVisible();
  await stage("approved");
  await page.reload();
  await expect(page.getByRole("link", { name: "Descargar el antes y después" })).toHaveAttribute(
    "href",
    `${EDIT}/download?video=antes-despues`,
  );
  const file = await page.request.get(`${EDIT}/download?video=antes-despues`);
  expect(file.status()).toBe(200);
  expect(file.headers()["content-disposition"]).toContain("prueba-a-camara-antes-y-despues.mp4");

  // Back in the editor it is still chosen, and it can be taken out.
  await stage("editing");
  await page.goto(EDIT);
  await open.click();
  await expect(form.getByLabel(/Llamado a la acción/)).toHaveValue("Comentá TELA");
  await form.getByRole("checkbox", { name: /También el antes y después/ }).uncheck();
  await form.getByRole("button", { name: "Exportar el video" }).click();
  await expect(page.getByText(/Renderizando el video final/)).toBeVisible();
  expect((await latestDocument(db, IDS.cameraEdit, "plan")).data.beforeAfter).toBeNull();
  await stage("editing");
  await heard(short);
});
