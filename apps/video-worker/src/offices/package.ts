import type { TaskImage } from "@radev/ai";
import { formatsFor } from "@radev/core";
import {
  buildCredits,
  buildDescription,
  buildShortDescription,
  checkPublication,
  contentHash,
  dossierSchema,
  imagesDocSchema,
  longPublicationSchema,
  type PackageDoc,
  PUBLICATION_RULES,
  type Publication,
  packageDocSchema,
  publicationSchema,
  recentPackagesOrder,
  sceneStarts,
  scriptChapters,
  scriptSchema,
  smallImagePath,
  thumbnailProps,
  usedImages,
  voiceDocSchema,
} from "@radev/video";
import { failedAi, type Office, OfficeFailure } from "../office";
import type { VideoRenderer } from "../remotion";
import { readDocument } from "./util";

// Oficina 8, Publicación: la IA propone título, gancho, capítulos y miniatura (el código controla que
// la imagen se use en el video, que el texto sea corto y que los capítulos estén separados); el código
// arma las descripciones (normal con capítulos, Short con #Shorts), los créditos y las miniaturas,
// solo de los formatos del video (ADR 0039). Todo queda en `package/`, que es lo que baja el operador.

const MAX_ATTEMPTS = 3;

export type PackageDeps = { renderer: Pick<VideoRenderer, "renderStills"> };

export const createPackageOffice =
  (deps: PackageDeps): Office =>
  async (ctx) => {
    const script = await readDocument(ctx, "script", scriptSchema);
    const dossier = await readDocument(ctx, "dossier", dossierSchema);
    const { candidates } = await readDocument(ctx, "images", imagesDocSchema);
    const voice = await readDocument(ctx, "voice", voiceDocSchema);
    const starts = sceneStarts(
      voice.scenes.map((s) => s.frames),
      script.scenes.map((s) => s.tail),
    );

    const used = usedImages(script, candidates);
    const images: TaskImage[] = [];
    for (const c of used) {
      const data = await ctx.files.read(smallImagePath(c.id));
      if (data)
        images.push({
          id: c.id,
          note: `${c.title} (${c.width}x${c.height})`,
          mime: "image/jpeg",
          data,
        });
    }
    const view = {
      title: script.title,
      scenes: script.scenes.map((s, i) => ({
        scene: i + 1,
        image: s.image,
        exact: s.exact,
        narration: s.narration,
      })),
    };

    // A long video (ADR 0034): the chapters are the script's, only 16:9. Only a Short (ADR 0039):
    // no chapters, they are for the 16:9 video. Either way the AI does not propose them.
    const long = script.chapters !== undefined;
    const formats = formatsFor(ctx.video);
    const hasNormal = formats.includes("16x9");
    const hasShort = formats.includes("9x16");
    const aiChapters = hasNormal && !long;
    const which = long
      ? " Es un video largo (5 a 8 minutos), solo horizontal: los capítulos los pone el código con los del guion, y la miniatura es solo horizontal."
      : !hasNormal
        ? " Es solo un Short (vertical): sin capítulos (no los devuelvas), y la miniatura es solo vertical."
        : !hasShort
          ? " Es solo el video horizontal, sin Short: la miniatura es solo horizontal."
          : "";
    let problems: string[] = [];
    let previous: unknown;
    let publication: Publication | undefined;
    let runId: string | undefined;
    // The same script and no note from the operator (another style, ADR 0040): what was already
    // written still holds, the AI is not paid again.
    const basis = contentHash(JSON.stringify([view, formats]));
    if (ctx.video.rejectionNote === null) {
      const before = packageDocSchema.safeParse(await ctx.document("package"));
      if (
        before.success &&
        before.data.basis === basis &&
        checkPublication(before.data.publication, script, starts).length === 0
      ) {
        publication = before.data.publication;
        ctx.log.info("publication reused");
      }
    }
    // The channel's latest titles, thumbnails and hooks (ADR 0038), so this one is not the same.
    const channelOrder = publication ? "" : recentPackagesOrder(await ctx.recentVideos());
    for (let attempt = 1; attempt <= MAX_ATTEMPTS && !publication; attempt++) {
      const answer = await ctx.ai.run(ctx.video, {
        task: "video.package",
        guides: "package",
        prompt:
          attempt === 1
            ? `Preparás la publicación con \`guion.json\`, \`dossier.json\` y las imágenes. Devolvé el objeto que pide el schema.${which}${channelOrder}`
            : `Lo anterior (\`anterior.json\`) tiene errores; devolvé todo corregido:\n${problems.map((p) => `- ${p}`).join("\n")}`,
        files: {
          "CLAUDE.md": PUBLICATION_RULES,
          "guion.json": JSON.stringify(view),
          "dossier.json": JSON.stringify({ topic: dossier.topic, summary: dossier.summary }),
          ...(previous ? { "anterior.json": JSON.stringify(previous) } : {}),
        },
        ...(attempt === 1 ? { images } : {}),
        schema: aiChapters ? publicationSchema : longPublicationSchema,
        effort: "low",
        maxTurns: 4,
        timeoutMs: 6 * 60_000,
      });
      if (!answer.ok) {
        if (answer.error.kind === "validation") {
          problems = answer.error.issues;
          continue;
        }
        return failedAi(answer.error, "La publicación");
      }
      previous = answer.data;
      const data: Partial<Publication> & Omit<Publication, "chapters"> = answer.data;
      const proposed: Publication = {
        ...data,
        chapters: long ? scriptChapters(script) : aiChapters ? (data.chapters ?? []) : [],
      };
      problems = checkPublication(proposed, script, starts);
      if (problems.length === 0) {
        publication = proposed;
        runId = answer.runId;
      }
    }
    if (!publication) {
      throw new OfficeFailure(`La publicación no pasó los controles: ${problems.join(" | ")}`);
    }

    const input = {
      publication,
      script,
      candidates,
      facts: dossier.facts,
      starts,
      ownVoice: voice.model === "own",
    };
    const normal = hasNormal ? buildDescription(input) : undefined;
    const short = hasShort ? buildShortDescription(input) : undefined;
    const credits = buildCredits(script, candidates);
    if (normal) {
      await ctx.files.write("package/descripcion.txt", new TextEncoder().encode(normal));
    }
    if (short) {
      await ctx.files.write("package/descripcion-short.txt", new TextEncoder().encode(short));
    }
    await ctx.files.write("package/creditos.txt", new TextEncoder().encode(credits));

    const thumb = candidates.find((c) => c.id === publication.thumbnail.image);
    if (!thumb) throw new OfficeFailure("La miniatura usa una imagen que no existe.", false);
    await deps.renderer.renderStills(
      formats.map((format) => ({
        props: thumbnailProps(publication, thumb, format),
        publicDir: ctx.mediaDir,
        outFile: `${ctx.mediaDir}/package/miniatura-${format}.png`,
      })),
    );

    const doc: PackageDoc = {
      publication,
      descriptionNormal: normal,
      descriptionShort: short,
      credits,
      basis,
      thumbnails: Object.fromEntries(
        formats.map((format) => [format, `package/miniatura-${format}.png`]),
      ),
    };
    return {
      kind: "done",
      documents: [{ kind: "package", data: doc, origin: "office", generationRunId: runId }],
    };
  };
