import {
  EDIT_FORMAT_LABELS,
  EDIT_ORIGINALS_KEEP_DAYS,
  type EditUploadZone,
  isSceneAssetKind,
} from "@radev/core";
import {
  editBytes,
  getBrandById,
  getCurrentEditDocument,
  getEdit,
  listBrandAssets,
  listBrands,
  listEditAssets,
  listEditDocumentVersions,
  mediaFreeBytes,
  statMediaFile,
} from "@radev/db";
import { brandVideoStyle } from "@radev/slides";
import {
  brandLookSchema,
  brandsNamedIn,
  CAMERA_MAX_RETURNS,
  cameraReviewDocSchema,
  colorSchema,
  EDIT_MUSIC_BED,
  editRenderDocSchema,
  editTranscriptDocSchema,
  type RecordingScriptDoc,
  recordingScriptDocSchema,
  recordingScriptText,
} from "@radev/video";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { Plate } from "@/components/console/plate";
import { Tally } from "@/components/console/tally";
import { AssetList } from "@/components/edits/asset-list";
import { CameraCut } from "@/components/edits/camera-cut";
import { DiskWarning } from "@/components/edits/disk-warning";
import {
  ApproveEditButton,
  BackToEditorButton,
  BackToUploadButton,
  DiscardEditButton,
  ReopenEditButton,
  RetryEditButton,
} from "@/components/edits/edit-controls";
import { EditCut } from "@/components/edits/edit-cut";
import { AskAi } from "@/components/edits/edit-panels";
import { EditUploader } from "@/components/edits/edit-uploader";
import { PublishKit } from "@/components/edits/publish-kit";
import { RecordingScript } from "@/components/edits/recording-script";
import { TranscriptView } from "@/components/edits/transcript-view";
import { GuideBrandProvider } from "@/components/guides/save-as-guide";
import { AutoRefresh } from "@/components/videos/auto-refresh";
import { buildCameraCut } from "@/lib/camera-cut";
import { db } from "@/lib/db";
import { buildEditCut } from "@/lib/edit-cut";
import { describeEdit } from "@/lib/edit-display";
import { loadPublishKit } from "@/lib/publish-kit";
import { formatDateTime } from "@/lib/time";
import { STUDIO_TIME_ZONE } from "@/lib/video-time";

export const metadata: Metadata = { title: "Edición · RAdev Social" };

const VOICE_LABELS = { elevenlabs: "Voz de IA", uploaded: "Tu audio", none: "Sin voz" } as const;

// One edit (ADR 0037): its material while it is uploaded and prepared, then the AI's cut playing
// in the editor, where it is changed by hand (E4) or by asking the AI; then the exported video to
// approve and download (E7).
export default async function EditPage({ params }: PageProps<"/edits/[id]">) {
  const id = z.uuid().safeParse((await params).id);
  const edit = id.success ? await getEdit(db, id.data) : null;
  if (!edit || edit.stage === "archived") notFound();
  const onCamera = edit.kind === "camera";
  // On camera the cut is changed from its text (C3) or by asking the AI.
  const editing = edit.stage === "editing" && !onCamera;
  const watching = edit.stage === "editing" && onCamera;
  const reviewing = edit.stage === "in_review" || edit.stage === "approved";
  const [
    assets,
    used,
    free,
    versions,
    checkDoc,
    voiceDoc,
    brand,
    brandFiles,
    renderDoc,
    bed,
    transcriptDoc,
    catalogDoc,
  ] = await Promise.all([
    listEditAssets(db, edit.id),
    editBytes(db, edit.id),
    mediaFreeBytes(),
    editing || watching ? listEditDocumentVersions(db, edit.id, "plan") : [],
    editing || watching ? getCurrentEditDocument(db, edit.id, "check") : null,
    editing ? getCurrentEditDocument(db, edit.id, "voice") : null,
    (editing || watching) && edit.brandId ? getBrandById(db, edit.brandId) : null,
    (editing || watching) && edit.brandId ? listBrandAssets(db, edit.brandId) : [],
    reviewing ? getCurrentEditDocument(db, edit.id, "render") : null,
    editing ? statMediaFile(`edits/${edit.id}/${EDIT_MUSIC_BED}`) : undefined,
    watching ? getCurrentEditDocument(db, edit.id, "transcript") : null,
    watching ? getCurrentEditDocument(db, edit.id, "catalog") : null,
  ]);
  // «Guion para grabar» (ADR 0044): on camera, before the recording is in.
  const scripting = onCamera && edit.stage === "uploading";
  const scriptVersions = scripting
    ? (await listEditDocumentVersions(db, edit.id, "script")).flatMap((doc) => {
        const parsed = recordingScriptDocSchema.safeParse(doc.data);
        return parsed.success
          ? [
              {
                version: doc.version,
                byHand: doc.origin === "operator",
                when: formatDateTime(doc.createdAt, STUDIO_TIME_ZONE),
                doc: parsed.data as RecordingScriptDoc,
              },
            ]
          : [];
      })
    : [];
  // After the recording: the script it was read from, to compare with the cut (G3).
  const usedScript =
    onCamera && !scripting
      ? recordingScriptDocSchema.safeParse(
          (await getCurrentEditDocument(db, edit.id, "script"))?.data,
        )
      : null;
  const render = editRenderDocSchema.safeParse(renderDoc?.data);
  // The one with the recording next to it, if it was exported too.
  const second = render.success ? render.data.beforeAfter : undefined;
  const kit = edit.stage === "approved" ? await loadPublishKit(edit) : null;
  const transcript = editTranscriptDocSchema.safeParse(transcriptDoc?.data);
  const planDoc = versions.at(-1) ?? null;
  // On camera (ADR 0051): the report of the cut that is open, not of one before it.
  const reviewed = watching ? cameraReviewDocSchema.safeParse(checkDoc?.data) : null;
  const cutReview =
    reviewed?.success && reviewed.data.planVersion === planDoc?.version ? reviewed.data : null;
  const checkedVersion = Number((checkDoc?.data as { planVersion?: unknown } | null)?.planVersion);
  const cut = editing
    ? buildEditCut({
        edit,
        plan: planDoc,
        check: checkDoc,
        voice: voiceDoc,
        checkedPlan: versions.find((v) => v.version === checkedVersion) ?? null,
        assets,
        brand: brandVideoStyle(brand ? { ...brand, assets: brandFiles } : null),
        bed: bed ? EDIT_MUSIC_BED : null,
        versions,
      })
    : null;
  const cameraCut = watching
    ? buildCameraCut({
        edit,
        plan: planDoc,
        transcript: transcriptDoc?.data,
        catalog: catalogDoc?.data,
        assets,
        brand: brandVideoStyle(brand ? { ...brand, assets: brandFiles } : null),
        versions,
      })
    : null;
  // The color the brand's new edits start with (ADR 0043, K3).
  const brandColor = brand
    ? { name: brand.name, color: colorSchema.safeParse(brand.footageColor).data ?? null }
    : null;
  // How the brand's new on-camera videos look (ADR 0054).
  const brandLook = brand
    ? { name: brand.name, look: brandLookSchema.safeParse(brand.videoLook).data ?? null }
    : null;
  // Without a brand, the AI knows nothing of one the recording names (ADR 0053, D1).
  const unbranded =
    watching && !edit.brandId && transcript.success
      ? brandsNamedIn(
          transcript.data,
          (await listBrands(db)).map((b) => b.name),
        )
      : [];
  const view = describeEdit(edit);
  const zones: EditUploadZone[] = [
    ...(onCamera ? (["recording"] as const) : []),
    "media",
    ...(edit.brandId ? [] : (["logo"] as const)),
    "music",
    ...(edit.voiceSource === "uploaded" ? (["voice"] as const) : []),
  ];
  const done = assets.filter((asset) => asset.preparedAt || asset.problem).length;
  const usable = assets.filter((a) => isSceneAssetKind(a.kind) && a.preparedAt && !a.problem);

  // The on-camera editor covers the page: there, it goes inside.
  const about = (
    <>
      {unbranded.length > 0 && (
        <p className="border-l border-tally-amber pl-4 text-sm text-ink">
          En la grabación nombrás {unbranded.join(" y ")}, pero esta edición no tiene marca: la IA
          no conoce sus datos (voz, precios, casos) para escribir sobre{" "}
          {unbranded.length > 1 ? "ellas" : "ella"}. Para que los use, creá la edición eligiendo esa
          marca.
        </p>
      )}

      <details className="rounded-md border border-bezel bg-panel px-4 py-3 text-sm">
        <summary className="cursor-pointer text-ink-dim">Tu pedido y tus datos</summary>
        <p className="mt-3 whitespace-pre-line text-ink">{edit.brief}</p>
        {edit.facts && <p className="mt-3 whitespace-pre-line text-ink-dim">{edit.facts}</p>}
        {usedScript?.success && (
          <div className="mt-4 flex flex-col gap-2 border-t border-bezel pt-3">
            <p className="plate-text text-ink-dim">
              El guion que tenías · {usedScript.data.seconds} s
            </p>
            <p className="whitespace-pre-line text-ink">
              {recordingScriptText(usedScript.data.parts)}
            </p>
          </div>
        )}
      </details>
    </>
  );

  return (
    <GuideBrandProvider brandId={edit.brandId}>
      <section aria-labelledby="edit-heading" className="flex flex-col gap-6">
        {(view.working ||
          edit.scriptRequest?.status === "writing" ||
          (kit && edit.publishRequest?.status === "working")) && <AutoRefresh seconds={4} />}
        <Link href="/edits" className="back-link">
          ← Editar mi material
        </Link>
        <Plate as="h1" id="edit-heading" aside={EDIT_FORMAT_LABELS[edit.format]}>
          {edit.name}
        </Plate>
        <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
          <Tally state={view.tally}>{view.status}</Tally>
          <span className="text-sm text-ink-dim">
            {onCamera ? "A cámara" : VOICE_LABELS[edit.voiceSource]}
          </span>
        </div>
        <DiskWarning freeBytes={free} />
        {!cameraCut && about}

        {edit.failure && (
          <div className="flex flex-col gap-3 border-l border-tally-red pl-4">
            <p className="text-sm text-ink">{edit.failure.message}</p>
            <div className="flex flex-wrap gap-3">
              {edit.failure.retryable && <RetryEditButton editId={edit.id} />}
              {edit.stage === "voicing" || edit.stage === "rendering" ? (
                <BackToEditorButton editId={edit.id} />
              ) : (
                <BackToUploadButton editId={edit.id} label="Volver a subir material" />
              )}
            </div>
          </div>
        )}

        {scripting && (
          <RecordingScript
            editId={edit.id}
            versions={scriptVersions}
            request={edit.scriptRequest}
            context={{ brief: edit.brief, facts: edit.facts }}
          />
        )}

        {edit.stage === "uploading" && (
          <section aria-labelledby="upload-heading" className="flex flex-col gap-4">
            <Plate id="upload-heading">Subí el material</Plate>
            <EditUploader
              editId={edit.id}
              zones={zones}
              usedBytes={used}
              canFinish={assets.some((asset) =>
                onCamera ? asset.recording : isSceneAssetKind(asset.kind),
              )}
            />
          </section>
        )}

        {edit.stage === "preparing" && !edit.failure && (
          <p className="text-sm text-ink">
            Preparando el material: {done} de {assets.length} archivos. Los videos largos en 4K
            pueden tardar varios minutos cada uno.
          </p>
        )}

        {edit.stage === "transcribing" && !edit.failure && (
          <p className="text-sm text-ink">
            Escuchando lo que grabaste para escribir qué se dice y cuándo. Tarda unas cinco veces lo
            que dura: dos minutos, unos diez. Podés cerrar la página.
          </p>
        )}

        {edit.stage === "planning" && !edit.failure && (
          <p className="text-sm text-ink">
            {onCamera ? (
              "La IA está mirando las tomas y eligiendo qué frases quedan. Tarda unos minutos; podés cerrar la página."
            ) : (
              <>
                La IA está mirando{" "}
                {usable.length === 1 ? "la toma" : `las ${usable.length} tomas y fotos`} y armando
                el corte; después otra pasada controla cada escena. Tarda unos minutos.
              </>
            )}
          </p>
        )}

        {edit.stage === "checking" && (
          <div className="flex flex-col items-start gap-3">
            {!edit.failure && (
              <p className="text-sm text-ink">
                El corte está listo y se está chequeando: una oficina mira la imagen y otra mide el
                sonido. Si encuentran algo serio, la IA lo corrige sola, hasta {CAMERA_MAX_RETURNS}{" "}
                veces. Podés cerrar la página.
              </p>
            )}
            <BackToEditorButton editId={edit.id} label="No esperar y abrir el editor" />
          </div>
        )}

        {edit.stage === "voicing" && !edit.failure && (
          <p className="text-sm text-ink">
            {edit.voiceSource === "uploaded"
              ? "Escuchando tu audio para armar los subtítulos. Tarda unas cinco veces lo que dura."
              : "Generando la voz con ElevenLabs. Tarda menos de un minuto; después vuelve al editor."}
          </p>
        )}

        {edit.stage === "rendering" && !edit.failure && (
          <p className="text-sm text-ink">
            Renderizando el video final con las copias en alta. Tarda unos minutos (más si hay otro
            video renderizándose: van de a uno).
          </p>
        )}

        {reviewing && (
          <section aria-labelledby="review-heading" className="flex flex-col gap-4">
            <Plate id="review-heading" aside={edit.stage === "approved" ? "Aprobado" : "Revisión"}>
              El video
            </Plate>
            {render.success ? (
              <div className="grid gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
                {/* biome-ignore lint/a11y/useMediaCaption: the captions are burned into the video */}
                <video
                  controls
                  preload="metadata"
                  src={`/media/edits/${edit.id}/${render.data.file}?v=${renderDoc?.version ?? 1}`}
                  className={`rounded-md border border-bezel bg-black ${edit.format === "9x16" ? "mx-auto max-h-[70vh] w-auto" : "w-full"}`}
                />
                <div className="flex flex-col gap-4 text-sm">
                  <p className="text-ink-dim">
                    {render.data.seconds.toFixed(1).replace(".", ",")} s ·{" "}
                    {(render.data.bytes / 1024 ** 2).toFixed(1).replace(".", ",")} MB · versión{" "}
                    {render.data.planVersion} del corte
                  </p>
                  {edit.stage === "in_review" ? (
                    <>
                      <p className="text-ink">
                        Miralo entero con sonido. Si está bien, aprobalo y se puede descargar; si
                        no, volvé al editor o pedile el cambio a la IA.
                      </p>
                      <div className="flex flex-wrap gap-3">
                        <ApproveEditButton editId={edit.id} />
                        <BackToEditorButton editId={edit.id} />
                      </div>
                      <AskAi editId={edit.id} dirty={false} />
                    </>
                  ) : (
                    <>
                      <a
                        href={`/edits/${edit.id}/download`}
                        className="console-button console-button-primary w-fit"
                        download
                      >
                        Descargar el video
                      </a>
                      {second && "file" in second && (
                        <a
                          href={`/edits/${edit.id}/download?video=antes-despues`}
                          className="console-button w-fit"
                          download
                        >
                          Descargar el antes y después
                        </a>
                      )}
                      {edit.originalsDeletedAt ? (
                        <p className="text-ink-dim">
                          El material original ya se borró: queda solo este video. No se puede
                          volver a editar.
                        </p>
                      ) : (
                        <>
                          {edit.approvedAt && (
                            <p className="text-tally-amber">
                              El material original se borra el{" "}
                              {formatDateTime(
                                new Date(
                                  edit.approvedAt.getTime() +
                                    EDIT_ORIGINALS_KEEP_DAYS * 24 * 60 * 60_000,
                                ),
                                STUDIO_TIME_ZONE,
                              )}{" "}
                              ({EDIT_ORIGINALS_KEEP_DAYS} días después de aprobar). Este video
                              queda; después ya no se puede volver a editar.
                            </p>
                          )}
                          <ReopenEditButton editId={edit.id} />
                        </>
                      )}
                    </>
                  )}
                </div>
              </div>
            ) : (
              <p className="text-sm text-tally-red">No encontré el video exportado.</p>
            )}
            {second && "problem" in second && (
              <p className="border-l border-tally-amber pl-4 text-sm text-ink">{second.problem}</p>
            )}
            {second && "file" in second && (
              <section aria-labelledby="before-after-heading" className="flex flex-col gap-3">
                <h2 id="before-after-heading" className="text-sm font-semibold text-ink">
                  Antes y después
                </h2>
                {/* biome-ignore lint/a11y/useMediaCaption: the captions are burned into the video */}
                <video
                  controls
                  preload="metadata"
                  aria-label="Antes y después"
                  src={`/media/edits/${edit.id}/${second.file}?v=${renderDoc?.version ?? 1}`}
                  className="max-h-[70vh] w-auto self-start rounded-md border border-bezel bg-black"
                />
              </section>
            )}
          </section>
        )}

        {kit && render.success && (
          <PublishKit
            editId={edit.id}
            latest={kit.latest}
            request={edit.publishRequest}
            known={kit.known}
            video={{
              src: `/media/edits/${edit.id}/${render.data.file}?v=${renderDoc?.version ?? 1}`,
              seconds: render.data.seconds,
              planVersion: render.data.planVersion,
              vertical: edit.format === "9x16",
            }}
            canDraw={edit.originalsDeletedAt === null}
          />
        )}

        {cut && (
          <section aria-labelledby="cut-heading" className="flex flex-col gap-4">
            <Plate id="cut-heading" aside="Editor">
              El corte
            </Plate>
            <EditCut editId={edit.id} name={edit.name} cut={cut} brandColor={brandColor} />
          </section>
        )}
        {watching && (
          <section aria-labelledby="cut-heading" className="flex flex-col gap-4">
            <Plate id="cut-heading" aside="A cámara">
              El corte
            </Plate>
            {cameraCut ? (
              <CameraCut
                editId={edit.id}
                name={edit.name}
                source={cameraCut}
                brandColor={brandColor}
                brandLook={brandLook}
                review={cutReview}
                about={about}
              />
            ) : (
              <>
                <p className="text-sm text-ink">
                  Todavía no hay un corte de esta grabación. Pedíselo a la IA.
                </p>
                <AskAi
                  editId={edit.id}
                  dirty={false}
                  placeholder="Ej.: armá un video de 30 segundos con lo más importante."
                />
                {transcript.success && <TranscriptView transcript={transcript.data} />}
              </>
            )}
          </section>
        )}
        {editing && !cut && (
          <p className="text-sm text-tally-red">
            No se pudo leer el corte. Pedile a la IA que lo arme de nuevo o volvé a subir material.
          </p>
        )}

        {edit.stage === "editing" && (
          <BackToUploadButton editId={edit.id} label="Sumar más material" />
        )}

        {!edit.originalsDeletedAt && (
          <section aria-labelledby="material-heading" className="flex flex-col gap-4">
            <Plate id="material-heading" aside={`${assets.length} archivos`}>
              Material
            </Plate>
            {cut || cameraCut || reviewing ? (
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
        )}

        <DiscardEditButton editId={edit.id} />
      </section>
    </GuideBrandProvider>
  );
}
