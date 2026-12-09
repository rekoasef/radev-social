import { EDIT_FORMAT_LABELS, type EditUploadZone, isSceneAssetKind } from "@radev/core";
import { editBytes, getEdit, listEditAssets, mediaFreeBytes } from "@radev/db";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { Plate } from "@/components/console/plate";
import { Tally } from "@/components/console/tally";
import { AssetList } from "@/components/edits/asset-list";
import { DiskWarning } from "@/components/edits/disk-warning";
import {
  BackToUploadButton,
  DiscardEditButton,
  RetryEditButton,
} from "@/components/edits/edit-controls";
import { EditUploader } from "@/components/edits/edit-uploader";
import { AutoRefresh } from "@/components/videos/auto-refresh";
import { db } from "@/lib/db";
import { describeEdit } from "@/lib/edit-display";

export const metadata: Metadata = { title: "Edición · RAdev Social" };

const VOICE_LABELS = { elevenlabs: "Voz de IA", uploaded: "Tu audio", none: "Sin voz" } as const;

// One edit (ADR 0037). For now: its material while it is uploaded and prepared. The AI's first cut
// and the editor come in the next stages.
export default async function EditPage({ params }: PageProps<"/edits/[id]">) {
  const id = z.uuid().safeParse((await params).id);
  const edit = id.success ? await getEdit(db, id.data) : null;
  if (!edit || edit.stage === "archived") notFound();
  const [assets, used, free] = await Promise.all([
    listEditAssets(db, edit.id),
    editBytes(db, edit.id),
    mediaFreeBytes(),
  ]);
  const view = describeEdit(edit);
  const zones: EditUploadZone[] = [
    "media",
    ...(edit.brandId ? [] : (["logo"] as const)),
    "music",
    ...(edit.voiceSource === "uploaded" ? (["voice"] as const) : []),
  ];
  const done = assets.filter((asset) => asset.preparedAt || asset.problem).length;
  const usable = assets.filter((a) => isSceneAssetKind(a.kind) && a.preparedAt && !a.problem);

  return (
    <section aria-labelledby="edit-heading" className="flex flex-col gap-6">
      {view.working && <AutoRefresh seconds={4} />}
      <Link href="/edits" className="back-link">
        ← Editar mi material
      </Link>
      <Plate as="h1" id="edit-heading" aside={EDIT_FORMAT_LABELS[edit.format]}>
        {edit.name}
      </Plate>
      <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
        <Tally state={view.tally}>{view.status}</Tally>
        <span className="text-sm text-ink-dim">{VOICE_LABELS[edit.voiceSource]}</span>
      </div>
      <DiskWarning freeBytes={free} />

      <details className="rounded-md border border-bezel bg-panel px-4 py-3 text-sm">
        <summary className="cursor-pointer text-ink-dim">Tu pedido y tus datos</summary>
        <p className="mt-3 whitespace-pre-line text-ink">{edit.brief}</p>
        {edit.facts && <p className="mt-3 whitespace-pre-line text-ink-dim">{edit.facts}</p>}
      </details>

      {edit.failure && (
        <div className="flex flex-col gap-3 border-l border-tally-red pl-4">
          <p className="text-sm text-ink">{edit.failure.message}</p>
          <div className="flex flex-wrap gap-3">
            {edit.failure.retryable && <RetryEditButton editId={edit.id} />}
            <BackToUploadButton editId={edit.id} label="Volver a subir material" />
          </div>
        </div>
      )}

      {edit.stage === "uploading" && (
        <section aria-labelledby="upload-heading" className="flex flex-col gap-4">
          <Plate id="upload-heading">Subí el material</Plate>
          <EditUploader
            editId={edit.id}
            zones={zones}
            usedBytes={used}
            canFinish={assets.some((asset) => isSceneAssetKind(asset.kind))}
          />
        </section>
      )}

      {edit.stage === "preparing" && !edit.failure && (
        <p className="text-sm text-ink">
          Preparando el material: {done} de {assets.length} archivos. Los videos largos en 4K pueden
          tardar varios minutos cada uno.
        </p>
      )}

      {edit.stage === "planning" && (
        <p className="text-sm text-ink">
          Material listo: {usable.length} {usable.length === 1 ? "toma o foto" : "tomas y fotos"}{" "}
          para usar. La IA que arma el primer corte todavía no está hecha: llega en la próxima
          etapa.
        </p>
      )}

      <section aria-labelledby="material-heading" className="flex flex-col gap-4">
        <Plate id="material-heading" aside={`${assets.length} archivos`}>
          Material
        </Plate>
        <AssetList assets={assets} deletable={edit.stage === "uploading"} />
      </section>

      <DiscardEditButton editId={edit.id} />
    </section>
  );
}
