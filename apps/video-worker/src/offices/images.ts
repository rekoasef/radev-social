import {
  buildPool,
  type CommonsClient,
  candidateFromHit,
  compactDossier,
  curatedHits,
  curationView,
  dossierArticles,
  dossierSchema,
  IMAGE_CURATOR_RULES,
  IMAGE_QUERY_RULES,
  imageCurationSchema,
  imageId,
  imageQueriesSchema,
  smallImagePath,
  thumbExtension,
} from "@radev/video";
import { failedAi, type Office } from "../office";
import { readDocument } from "./util";

// Oficina 3, Imágenes: primero las imágenes libres de los artículos de Wikipedia que cita el dossier
// (son del caso mismo, entran siempre); después la IA propone consultas, el código busca en Wikimedia Commons (licencias
// libres, con pausas), la IA elige por texto entre ~240 resultados y se bajan las elegidas, cada una
// con una copia chica para que la IA las mire sin gastar de más. Bajar es idempotente: lo que ya
// está en disco y salió de la misma dirección no se vuelve a pedir (`i07` es el séptimo de una
// selección, no siempre la misma imagen).

/** The script AI looks at every candidate: more costs tokens without helping. */
const MAX_CANDIDATES = 46;

export type ImagesDeps = {
  commons: Pick<
    CommonsClient,
    "searchFiles" | "searchCategoryFiles" | "fileByTitle" | "articleFiles" | "download"
  >;
  /** A 640 px JPEG copy (ffmpeg). */
  shrink(bytes: Uint8Array): Promise<Uint8Array>;
  sizeOf(bytes: Uint8Array): { width: number; height: number } | undefined;
};

export const createImagesOffice =
  (deps: ImagesDeps): Office =>
  async (ctx) => {
    const dossier = await readDocument(ctx, "dossier", dossierSchema);
    const { json } = compactDossier(dossier);

    const queries = await ctx.ai.run(ctx.video, {
      task: "video.images",
      prompt:
        "Leé `dossier.json` y devolvé las consultas de búsqueda de imágenes para Wikimedia Commons.",
      files: { "CLAUDE.md": IMAGE_QUERY_RULES, "dossier.json": json },
      schema: imageQueriesSchema,
      effort: "low",
      maxTurns: 2,
      timeoutMs: 4 * 60_000,
    });
    if (!queries.ok) return failedAi(queries.error, "Las consultas de imágenes");

    const articles = dossierArticles(dossier.facts.map((f) => f.url));
    const pool = await buildPool(deps.commons, { queries: queries.data.queries, articles }, (m) =>
      ctx.log.info(m),
    );
    ctx.log.info("pool built", { results: pool.length });

    const curation = await ctx.ai.run(ctx.video, {
      task: "video.images",
      prompt:
        "Elegí las imágenes para el video con `resultados.json` y `dossier.json`. Devolvé los `n` elegidos.",
      files: {
        "CLAUDE.md": IMAGE_CURATOR_RULES,
        "dossier.json": json,
        "resultados.json": JSON.stringify(curationView(pool)),
      },
      schema: imageCurationSchema,
      effort: "low",
      maxTurns: 2,
      timeoutMs: 5 * 60_000,
    });
    if (!curation.ok) return failedAi(curation.error, "La curaduría de imágenes");

    // The article's images are of the case: always in, first. The rest is what the curator chose.
    const fromArticle = pool.filter((h) => h.article);
    const chosen = [
      ...fromArticle,
      ...curatedHits(pool, curation.data.keep).filter((h) => !h.article),
    ].slice(0, MAX_CANDIDATES);
    const candidates = [];
    for (const [i, hit] of chosen.entries()) {
      const id = imageId(i + 1);
      const file = `images/${id}.${thumbExtension(hit.thumb)}`;
      // The id is only a position in this run's selection: a file left by an earlier run (a retry,
      // a video sent back) is reused only if it came from the same address.
      const source = new TextEncoder().encode(hit.thumb);
      const sourceFile = `${file}.source`;
      const saved = await ctx.files.read(sourceFile);
      const same = saved !== undefined && Buffer.from(saved).equals(source);
      let bytes = same ? await ctx.files.read(file) : undefined;
      const reused = bytes !== undefined;
      if (!bytes) {
        bytes = await deps.commons.download(hit.thumb);
        await ctx.files.write(file, bytes);
      }
      if (!reused || !(await ctx.files.read(smallImagePath(id)))) {
        await ctx.files.write(smallImagePath(id), await deps.shrink(bytes));
      }
      // Last: if the run is cut before this, the next one downloads the picture again.
      if (!reused) await ctx.files.write(sourceFile, source);
      candidates.push(candidateFromHit(hit, id, file, deps.sizeOf(bytes)));
    }
    ctx.log.info("images ready", { candidates: candidates.length });
    return {
      kind: "done",
      documents: [
        {
          kind: "images",
          data: { candidates },
          origin: "office",
          generationRunId: curation.runId,
        },
      ],
    };
  };
