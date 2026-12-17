import { GUIDE_WORK_INFO } from "@radev/core";
import { getGuide, listBrands } from "@radev/db";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { Plate } from "@/components/console/plate";
import { Tally } from "@/components/console/tally";
import { DeleteGuide } from "@/components/guides/delete-guide";
import { GuideForm } from "@/components/guides/guide-form";
import { db } from "@/lib/db";
import { formatDateTime } from "@/lib/time";
import { STUDIO_TIME_ZONE } from "@/lib/video-time";
import { restoreGuideAction, setGuideActiveAction } from "../actions";

export const metadata: Metadata = { title: "Guía · RAdev Social" };

function single(value: string | string[] | undefined): string | undefined {
  return typeof value === "string" ? value : undefined;
}

// One guide: its text (every save with a change is a version), pausing it, and its history.
export default async function GuidePage({ params, searchParams }: PageProps<"/guides/[id]">) {
  const [{ id }, query] = await Promise.all([params, searchParams]);
  if (!z.uuid().safeParse(id).success) notFound();
  const [found, all] = await Promise.all([getGuide(db, id), listBrands(db)]);
  if (!found) notFound();
  const { guide, versions } = found;
  // Its brand stays in the list even if it was archived later.
  const brands = all.filter((b) => b.archivedAt === null || b.id === guide.brandId);
  const viewing = Number(single(query.v));
  const old = versions.find((v) => v.version === viewing && v.version !== guide.version);
  const when = (at: Date) => formatDateTime(at, STUDIO_TIME_ZONE);

  return (
    <>
      <section aria-labelledby="guide-heading" className="flex flex-col gap-6">
        <Link href="/guides" className="back-link">
          ← Guías
        </Link>
        <Plate
          as="h1"
          id="guide-heading"
          aside={
            <Tally state={guide.active ? "ready" : "off"}>
              {guide.active ? "Activa" : "Pausada"}
            </Tally>
          }
        >
          {guide.title}
        </Plate>
        <div className="flex flex-wrap items-center gap-3">
          <form action={setGuideActiveAction}>
            <input type="hidden" name="id" value={guide.id} />
            <input type="hidden" name="active" value={guide.active ? "false" : "true"} />
            <button type="submit" className="console-button">
              {guide.active ? "Pausar" : "Activar"}
            </button>
          </form>
          <DeleteGuide id={guide.id} title={guide.title} />
          <p className="text-sm text-ink-faint">
            {guide.active
              ? `La leen los pedidos de ${GUIDE_WORK_INFO[guide.work].label.toLowerCase()}${guide.brandName ? ` de ${guide.brandName}` : ""}.`
              : "Pausada: no la lee ningún pedido."}
          </p>
        </div>

        {old ? (
          <div className="flex flex-col gap-4">
            <div className="flex flex-wrap items-center gap-3">
              <Tally state="off">
                Versión {old.version} · {when(old.createdAt)}
              </Tally>
              <Link href={`/guides/${guide.id}`} className="console-button">
                Volver a la actual
              </Link>
              <form action={restoreGuideAction}>
                <input type="hidden" name="id" value={guide.id} />
                <input type="hidden" name="version" value={old.version} />
                <button type="submit" className="console-button console-button-primary">
                  Restaurar esta versión
                </button>
              </form>
            </div>
            <pre className="console-field max-h-[36rem] overflow-auto whitespace-pre-wrap font-mono text-sm leading-relaxed">
              {old.content}
            </pre>
          </div>
        ) : (
          <GuideForm
            key={guide.version}
            guideId={guide.id}
            initial={{
              title: guide.title,
              work: guide.work,
              brandId: guide.brandId,
              content: guide.content,
            }}
            brands={brands.map((b) => ({ id: b.id, name: b.name, codePrefix: b.codePrefix }))}
          />
        )}
      </section>

      {versions.length > 1 && (
        <section aria-labelledby="history-heading" className="flex flex-col gap-6">
          <Plate id="history-heading" aside={`${versions.length}`}>
            Historial
          </Plate>
          <ul className="flex flex-col divide-y divide-bezel rounded-md border border-bezel">
            {versions.map((v) => (
              <li
                key={v.id}
                className="flex flex-wrap items-center justify-between gap-3 px-4 py-3"
              >
                <span className="flex items-center gap-3 text-sm text-ink">
                  <span className="timecode">v{v.version}</span>
                  <span className="text-ink-dim">
                    {when(v.createdAt)} · {[...v.content.trimEnd()].length.toLocaleString("es-AR")}{" "}
                    caracteres
                  </span>
                  {v.version === guide.version && <Tally state="ready">Actual</Tally>}
                </span>
                {v.version !== guide.version && v.version !== old?.version && (
                  <Link href={`/guides/${guide.id}?v=${v.version}`} className="console-button">
                    Ver
                  </Link>
                )}
              </li>
            ))}
          </ul>
          <p className="text-xs text-ink-faint">
            Restaurar crea una versión nueva con ese texto: no se pierde ninguna.
          </p>
        </section>
      )}
    </>
  );
}
