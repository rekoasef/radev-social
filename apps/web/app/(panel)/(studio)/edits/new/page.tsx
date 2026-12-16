import { listVoices, mediaFreeBytes } from "@radev/db";
import type { Metadata } from "next";
import Link from "next/link";
import { Plate } from "@/components/console/plate";
import { DiskWarning } from "@/components/edits/disk-warning";
import { NewEditForm } from "@/components/edits/new-edit-form";
import { getBrandContext } from "@/lib/active-brand";
import { db } from "@/lib/db";

export const metadata: Metadata = { title: "Nueva edición · RAdev Social" };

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
      <NewEditForm
        brands={brands
          .filter((brand) => brand.archivedAt === null)
          .map(({ id, name, codePrefix }) => ({ id, name, codePrefix }))}
        voices={choices.map(({ id, name, use, previewUrl }) => ({ id, name, use, previewUrl }))}
      />
    </section>
  );
}
