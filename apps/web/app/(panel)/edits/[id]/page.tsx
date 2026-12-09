import { EDIT_FORMAT_LABELS, type EditUploadZone, isSceneAssetKind } from "@radev/core";
import {
  editBytes,
  getBrandById,
  getCurrentEditDocument,
  getEdit,
  listBrandAssets,
  listEditAssets,
  listEditDocumentVersions,
  mediaFreeBytes,
} from "@radev/db";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { Plate } from "@/components/console/plate";
import { Tally } from "@/components/console/tally";
import { AssetList } from "@/components/edits/asset-list";
import { DiskWarning } from "@/components/edits/disk-warning";
import {
  BackToEditorButton,
  BackToUploadButton,
  DiscardEditButton,
  RetryEditButton,
} from "@/components/edits/edit-controls";
import { EditCut } from "@/components/edits/edit-cut";
import { EditUploader } from "@/components/edits/edit-uploader";
import { AutoRefresh } from "@/components/videos/auto-refresh";
import { db } from "@/lib/db";
import { brandStyle, buildEditCut } from "@/lib/edit-cut";
import { describeEdit } from "@/lib/edit-display";

export const metadata: Metadata = { title: "Edición · RAdev Social" };

const VOICE_LABELS = { elevenlabs: "Voz de IA", uploaded: "Tu audio", none: "Sin voz" } as const;

// One edit (ADR 0037): its material while it is uploaded and prepared, then the AI's cut playing
// in the editor, where it is changed by hand (E4) or by asking the AI.
export default async function EditPage({ params }: PageProps<"/edits/[id]">) {
  const id = z.uuid().safeParse((await params).id);
  const edit = id.success ? await getEdit(db, id.data) : null;
  if (!edit || edit.stage === "archived") notFound();
  const editing = edit.stage === "editing";
  const [assets, used, free, versions, checkDoc, voiceDoc, brand, brandFiles] = await Promise.all([
    listEditAssets(db, edit.id),
    editBytes(db, edit.id),
    mediaFreeBytes(),
    editing ? listEditDocumentVersions(db, edit.id, "plan") : [],
    editing ? getCurrentEditDocument(db, edit.id, "check") : null,
    editing ? getCurrentEditDocument(db, edit.id, "voice") : null,
    editing && edit.brandId ? getBrandById(db, edit.brandId) : null,
    editing && edit.brandId ? listBrandAssets(db, edit.brandId) : [],
  ]);
  const planDoc = versions.at(-1) ?? null;
  const checkedVersion = Number((checkDoc?.data as { planVersion?: unknown } | null)?.planVersion);
  const cut = editing
    ? buildEditCut({
        edit,
        plan: planDoc,
        check: checkDoc,
        voice: voiceDoc,
        checkedPlan: versions.find((v) => v.version === checkedVersion) ?? null,
        assets,
        brand: brandStyle(brand ? { ...brand, assets: brandFiles } : null),
        versions,
      })
    : null;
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
            {edit.stage === "voicing" ? (
              <BackToEditorButton editId={edit.id} />
            ) : (
              <BackToUploadButton editId={edit.id} label="Volver a subir material" />
            )}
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

      {edit.stage === "planning" && !edit.failure && (
        <p className="text-sm text-ink">
          La IA está mirando{" "}
          {usable.length === 1 ? "la toma" : `las ${usable.length} tomas y fotos`} y armando el
          corte; después otra pasada controla cada escena. Tarda unos minutos.
        </p>
      )}

      {edit.stage === "voicing" && !edit.failure && (
        <p className="text-sm text-ink">
          {edit.voiceSource === "uploaded"
            ? "Escuchando tu audio para armar los subtítulos. Tarda más o menos lo que dura el audio."
            : "Generando la voz con ElevenLabs. Tarda menos de un minuto; después vuelve al editor."}
        </p>
      )}

      {cut && (
        <section aria-labelledby="cut-heading" className="flex flex-col gap-4">
          <Plate id="cut-heading" aside="Editor">
            El corte
          </Plate>
          <EditCut editId={edit.id} cut={cut} />
        </section>
      )}
      {edit.stage === "editing" && !cut && (
        <p className="text-sm text-tally-red">
          No se pudo leer el corte. Pedile a la IA que lo arme de nuevo o volvé a subir material.
        </p>
      )}

      {edit.stage === "editing" && (
        <BackToUploadButton editId={edit.id} label="Sumar más material" />
      )}

      <section aria-labelledby="material-heading" className="flex flex-col gap-4">
        <Plate id="material-heading" aside={`${assets.length} archivos`}>
          Material
        </Plate>
        {cut ? (
          <details>
            <summary className="cursor-pointer text-sm text-ink-dim">Ver el material</summary>
            <div className="mt-4">
              <AssetList assets={assets} deletable={false} />
            </div>
          </details>
        ) : (
          <AssetList assets={assets} deletable={edit.stage === "uploading"} />
        )}
      </section>

      <DiscardEditButton editId={edit.id} />
    </section>
  );
}
