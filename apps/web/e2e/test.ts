// The walkthroughs' `test`: every page they open must not break. An exception in the browser, an
// error in its console or an answer 500 of the server fails the test, whatever it was checking.
import { test as base, expect } from "@playwright/test";
import pg from "pg";
import { DATABASE_URL } from "./env";

export const test = base.extend<{ problems: string[] }, { db: pg.Pool }>({
  problems: [
    async ({ page }, use) => {
      const problems: string[] = [];
      page.on("pageerror", (error) => problems.push(`excepción: ${error.message}`));
      page.on("console", (message) => {
        if (message.type() === "error") problems.push(`consola: ${message.text()}`);
      });
      page.on("response", (response) => {
        if (response.status() >= 500) problems.push(`${response.status()} ${response.url()}`);
      });
      await use(problems);
      expect(problems, "la página tuvo errores").toEqual([]);
    },
    { auto: true },
  ],
  // To check what was saved, straight from the throwaway database.
  db: [
    async ({}, use) => {
      const pool = new pg.Pool({ connectionString: DATABASE_URL, max: 2 });
      await use(pool);
      await pool.end();
    },
    { scope: "worker" },
  ],
});

export { expect };

/** The data of an edit's newest document of a kind. */
export async function latestDocument(
  db: pg.Pool,
  editId: string,
  kind: string,
): Promise<{ version: number; data: Record<string, unknown> }> {
  const { rows } = await db.query(
    "select version, data from edit_documents where edit_id = $1 and kind = $2 order by version desc limit 1",
    [editId, kind],
  );
  return rows[0];
}
