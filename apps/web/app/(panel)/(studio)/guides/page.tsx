import { GUIDE_WORK_INFO, GUIDE_WORKS, MAX_ACTIVE_GUIDES } from "@radev/core";
import { listGuides } from "@radev/db";
import type { Metadata } from "next";
import Link from "next/link";
import { Plate } from "@/components/console/plate";
import { Tally } from "@/components/console/tally";
import { db } from "@/lib/db";
import { formatDateTime } from "@/lib/time";
import { STUDIO_TIME_ZONE } from "@/lib/video-time";

export const metadata: Metadata = { title: "Guías · RAdev Social" };

// The operator's guides (ADR 0041), by work: what the AI reads, after the platform's rules, in
// each request of that work.
export default async function GuidesPage() {
  const guides = await listGuides(db);

  return (
    <section aria-labelledby="guides-heading" className="flex flex-col gap-6">
      <Plate
        as="h1"
        id="guides-heading"
        aside={
          <Link href="/guides/new" className="console-button">
            Nueva guía
          </Link>
        }
      >
        Guías
      </Plate>
      <p className="max-w-[70ch] text-sm text-ink-dim">
        Tu criterio, por escrito: qué tiene que hacer la IA y qué no en cada trabajo. Se aplican
        solas en cada pedido de ese trabajo, después de las reglas de la plataforma, que mandan si
        se contradicen. Cuando un video no te guste, anotá acá por qué.
      </p>

      {guides.length === 0 ? (
        <div className="rounded-md border border-dashed border-bezel px-5 py-10">
          <p className="text-base text-ink">Todavía no hay guías.</p>
          <p className="mt-1 text-sm text-ink-dim">
            Empezá con{" "}
            <Link href="/guides/new" className="underline underline-offset-2">
              Nueva guía
            </Link>
            , por ejemplo con cómo querés los cortes.
          </p>
        </div>
      ) : (
        GUIDE_WORKS.map((work) => {
          const mine = guides.filter((g) => g.work === work);
          if (mine.length === 0) return null;
          const active = mine.filter((g) => g.active).length;
          return (
            <section key={work} aria-labelledby={`work-${work}`} className="flex flex-col gap-3">
              <h2
                id={`work-${work}`}
                className="flex items-baseline justify-between gap-3 text-sm text-ink"
              >
                <span className="plate-text">{GUIDE_WORK_INFO[work].label}</span>
                <span className="timecode text-xs text-ink-faint">
                  {active}/{MAX_ACTIVE_GUIDES} activas
                </span>
              </h2>
              <ul className="flex flex-col divide-y divide-bezel overflow-hidden rounded-md border border-bezel bg-panel">
                {mine.map((guide) => (
                  <li key={guide.id}>
                    <Link
                      href={`/guides/${guide.id}`}
                      className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-4 px-4 py-3 hover:bg-panel-raised"
                    >
                      <span className="flex min-w-0 flex-col gap-0.5">
                        <span className="truncate text-sm font-medium text-ink">{guide.title}</span>
                        <span className="truncate text-xs text-ink-dim">
                          {guide.brandName ?? "Todas las marcas"} · v{guide.version} ·{" "}
                          {formatDateTime(guide.savedAt, STUDIO_TIME_ZONE)}
                        </span>
                      </span>
                      <Tally state={guide.active ? "ready" : "off"}>
                        {guide.active ? "Activa" : "Pausada"}
                      </Tally>
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          );
        })
      )}
    </section>
  );
}
