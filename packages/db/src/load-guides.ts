import { readdir, readFile } from "node:fs/promises";
import { type GuideWork, isGuideWork } from "@radev/core";
import { createDb } from "./client";
import { loadRootEnv } from "./load-root-env";
import { createGuide, listGuides } from "./queries/guides";

// Loads the guides of seeds/guides (ADR 0041) for every brand: `pnpm --filter @radev/db guides:load`.
// Apart from the seed, which runs on every start: a guide the operator deleted would come back. One
// that is there, with the same title and work, is left as it is: what is edited in the panel wins.

loadRootEnv();

const dir = new URL("../../../seeds/guides/", import.meta.url);
const { db, pool } = createDb();

function parse(file: string, text: string): { title: string; work: GuideWork; content: string } {
  const [, head = "", content = ""] = /^---\n([\s\S]*?)\n---\n([\s\S]*)$/.exec(text) ?? [];
  const title = /^title: "(.+)"$/m.exec(head)?.[1];
  const work = /^work: (\w+)$/m.exec(head)?.[1];
  if (!title || !isGuideWork(work)) throw new Error(`${file}: le falta el título o el trabajo.`);
  return { title, work, content };
}

try {
  const there = await listGuides(db);
  for (const file of (await readdir(dir)).filter((f) => f.endsWith(".md")).sort()) {
    const guide = parse(file, await readFile(new URL(file, dir), "utf8"));
    if (there.some((g) => g.title === guide.title && g.work === guide.work)) {
      console.log(`Ya estaba: ${guide.title}`);
      continue;
    }
    const result = await createGuide(db, { ...guide, brandId: null });
    if (!result.ok) throw new Error(`${file}: ${result.error}`);
    console.log(`Cargada: ${guide.title}`);
  }
} finally {
  await pool.end();
}
