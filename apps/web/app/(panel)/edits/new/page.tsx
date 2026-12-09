import { listVoices, mediaFreeBytes } from "@radev/db";
import type { Metadata } from "next";
import Link from "next/link";
import { Plate } from "@/components/console/plate";
import { DiskWarning } from "@/components/edits/disk-warning";
import { NewEditForm } from "@/components/edits/new-edit-form";
import { getBrandContext } from "@/lib/active-brand";
import { db } from "@/lib/db";

export const metadata: Metadata = { title: "Nueva edición · RAdev Social" };

const STEPS = [
  ["1", "Subís tus videos, fotos y audio"],
  ["2", "Se prepara el material"],
  ["3", "La IA arma el primer corte"],
  ["4", "Lo cambiás en el editor"],
  ["5", "Generás la voz y exportás"],
] as const;

export default async function NewEditPage() {
  const [{ brands }, voices, free] = await Promise.all([
    getBrandContext(),
    listVoices(db),
    mediaFreeBytes(),
  ]);
  const choices = voices
    .filter((voice) => voice.provider === "elevenlabs" && voice.language === "es" && voice.active)
    // Ads first: this is commercial work.
    .sort((a, b) => Number(b.use === "commercial") - Number(a.use === "commercial"));

  return (
    <section aria-labelledby="new-edit-heading" className="flex flex-col gap-6">
      <Link href="/edits" className="back-link">
        ← Editar mi material
      </Link>
      <Plate as="h1" id="new-edit-heading">
        Nueva edición
      </Plate>
      <DiskWarning freeBytes={free} />
      <div className="grid items-start gap-10 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)]">
        <NewEditForm
          brands={brands
            .filter((brand) => brand.archivedAt === null)
            .map(({ id, name, codePrefix }) => ({ id, name, codePrefix }))}
          voices={choices.map(({ id, name, use, previewUrl }) => ({
            id,
            name,
            use,
            previewUrl,
          }))}
        />
        <aside className="flex flex-col gap-4">
          <Plate>Cómo sigue</Plate>
          <ol className="divide-y divide-bezel">
            {STEPS.map(([n, step]) => (
              <li key={n} className="grid grid-cols-[1.6rem_1fr] py-2.5 text-sm text-ink">
                <span className="timecode text-xs text-ink-faint">{n}</span>
                <span>{step}</span>
              </li>
            ))}
          </ol>
          <p className="text-sm text-ink-faint">
            Hasta 500 MB por archivo y 2 GB por edición. Nada gasta voz ni render hasta que lo
            pidas.
          </p>
        </aside>
      </div>
    </section>
  );
}
