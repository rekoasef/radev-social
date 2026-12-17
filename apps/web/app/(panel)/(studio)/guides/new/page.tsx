import { isGuideWork } from "@radev/core";
import { listBrands } from "@radev/db";
import type { Metadata } from "next";
import Link from "next/link";
import { Plate } from "@/components/console/plate";
import { GuideForm } from "@/components/guides/guide-form";
import { db } from "@/lib/db";

export const metadata: Metadata = { title: "Nueva guía · RAdev Social" };

function single(value: string | string[] | undefined): string | undefined {
  return typeof value === "string" ? value : undefined;
}

// A new guide. From an edit, «Guardar como guía» brings its work, brand and the note as a start.
export default async function NewGuidePage({ searchParams }: PageProps<"/guides/new">) {
  const [query, all] = await Promise.all([searchParams, listBrands(db)]);
  const brands = all.filter((b) => b.archivedAt === null);
  const work = single(query.work);
  const brand = single(query.brand);

  return (
    <section aria-labelledby="new-guide-heading" className="flex flex-col gap-6">
      <Link href="/guides" className="back-link">
        ← Guías
      </Link>
      <Plate as="h1" id="new-guide-heading">
        Nueva guía
      </Plate>
      <GuideForm
        initial={{
          title: "",
          work: isGuideWork(work) ? work : "camera",
          brandId: brands.some((b) => b.id === brand) ? (brand ?? null) : null,
          content: single(query.text) ?? "",
        }}
        brands={brands.map((b) => ({ id: b.id, name: b.name, codePrefix: b.codePrefix }))}
      />
    </section>
  );
}
