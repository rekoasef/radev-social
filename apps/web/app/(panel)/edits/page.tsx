import { EDIT_FORMAT_LABELS, EDIT_KIND_LABELS, formatBytes } from "@radev/core";
import { listEdits, mediaFreeBytes } from "@radev/db";
import type { Metadata } from "next";
import Link from "next/link";
import { Plate } from "@/components/console/plate";
import { Tally } from "@/components/console/tally";
import { DiskWarning } from "@/components/edits/disk-warning";
import { AutoRefresh } from "@/components/videos/auto-refresh";
import { db } from "@/lib/db";
import { describeEdit } from "@/lib/edit-display";

export const metadata: Metadata = { title: "Editar mi material · RAdev Social" };

// Edits with the operator's own footage (ADR 0037): every edit that is not discarded.
export default async function EditsPage() {
  const [all, free] = await Promise.all([listEdits(db), mediaFreeBytes()]);
  const edits = all
    .filter((edit) => edit.stage !== "archived")
    .map((edit) => ({ edit, view: describeEdit(edit) }));
  const moving = edits.some(({ view }) => view.working);

  return (
    <section aria-labelledby="edits-heading" className="flex flex-col gap-6">
      {moving && <AutoRefresh seconds={5} />}
      <Link href="/videos" className="back-link">
        ← Estudio
      </Link>
      <Plate
        as="h1"
        id="edits-heading"
        aside={
          <Link href="/edits/new" className="console-button">
            Nueva edición
          </Link>
        }
      >
        Editar mi material
      </Plate>
      <DiskWarning freeBytes={free} />
      {edits.length === 0 ? (
        <div className="rounded-md border border-dashed border-bezel px-5 py-10">
          <p className="text-base text-ink">Todavía no editaste nada.</p>
          <p className="mt-1 text-sm text-ink-dim">
            Subí tus videos y fotos, contá qué querés y la IA arma el primer corte. Empezá con{" "}
            <Link href="/edits/new" className="underline underline-offset-2">
              Nueva edición
            </Link>
            .
          </p>
        </div>
      ) : (
        <ul className="flex flex-col divide-y divide-bezel overflow-hidden rounded-md border border-bezel bg-panel">
          {edits.map(({ edit, view }) => (
            <li key={edit.id}>
              <Link
                href={`/edits/${edit.id}`}
                className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-4 px-4 py-3 hover:bg-panel-raised"
              >
                <span className="flex min-w-0 flex-col gap-0.5">
                  <span className="truncate text-sm font-medium text-ink">{edit.name}</span>
                  <span className="truncate text-xs text-ink-faint">
                    {EDIT_KIND_LABELS[edit.kind]} · {EDIT_FORMAT_LABELS[edit.format]}
                  </span>
                </span>
                <Tally state={view.tally} className="min-w-0 text-sm">
                  <span className="line-clamp-1">{view.status}</span>
                </Tally>
              </Link>
            </li>
          ))}
        </ul>
      )}
      <p className="text-sm text-ink-faint">
        Libre en el disco: {formatBytes(free)}. Los originales de cada edición se borran 7 días
        después de aprobarla; el video final queda.
      </p>
    </section>
  );
}
