import { stageLabel } from "@radev/core";
import { getVideo, listUsageEvents, listVideos, studioUsage } from "@radev/db";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { Plate } from "@/components/console/plate";
import { Tally } from "@/components/console/tally";
import { AskedOfAi, GuideBrandProvider } from "@/components/guides/save-as-guide";
import { AutoRefresh } from "@/components/videos/auto-refresh";
import { FolderTab } from "@/components/videos/folder-tab";
import { ScriptDesk } from "@/components/videos/script-desk";
import { SimilarityNotes } from "@/components/videos/similarity-notes";
import { DiscardVideoButton, RetryVideoForm } from "@/components/videos/video-controls";
import { VideoDesk } from "@/components/videos/video-desk";
import { db } from "@/lib/db";
import { framesQueued } from "@/lib/jobs";
import { loadDelivery } from "@/lib/video-delivery";
import { describeVideo, folders } from "@/lib/video-display";
import { loadScriptDocuments } from "@/lib/video-documents";
import { combineRecordings, loadRecordings } from "@/lib/video-recording";
import { scriptRequests } from "@/lib/video-requests";
import { scriptDesk } from "@/lib/video-script";
import { loadSimilarity } from "@/lib/video-similarity";
import { STUDIO_TIME_ZONE, startOfDay, startOfMonth } from "@/lib/video-time";

export const metadata: Metadata = { title: "Video · RAdev Social" };

// A video's page: where it is, the desk where it waits (script or video) or what it left once
// approved, and what can be done when it stopped.
export default async function VideoPage({ params }: PageProps<"/videos/[id]">) {
  const id = z.uuid().safeParse((await params).id);
  const video = id.success ? await getVideo(db, id.data) : null;
  if (!video) notFound();
  const view = describeVideo(video, new Date(), STUDIO_TIME_ZONE);
  const tab = folders(await listVideos(db)).get(video.id);
  const stopped = video.failure !== null || video.pausedAt !== null;
  const documents = video.stage === "script_review" ? await loadScriptDocuments(video.id) : null;
  const finished = video.stage === "in_review" || video.stage === "approved";
  const delivery = finished ? await loadDelivery(video) : null;
  // Only at the two desks: that is where the operator can still change it (ADR 0038).
  const similarity = documents || video.stage === "in_review" ? await loadSimilarity(video) : null;
  const desk = documents
    ? scriptDesk({ videoId: video.id, topic: video.topic, ...documents })
    : null;
  // Only while a drawing is on its way: without the worker the page would refresh forever.
  const drawing =
    desk !== null && desk.framesPending > 0 && (await framesQueued(video.id).catch(() => false));
  const recordings = documents ? await loadRecordings(video.id, documents.script) : [];
  const recording = combineRecordings(recordings);
  // What was asked of the script, to turn it into a guide (ADR 0041).
  const asked = documents || finished ? scriptRequests(await listUsageEvents(db, video.id)) : [];
  const now = new Date();
  const quota = documents
    ? (
        await studioUsage(
          db,
          startOfDay(now, STUDIO_TIME_ZONE),
          startOfMonth(now, STUDIO_TIME_ZONE),
        )
      ).quota
    : null;

  return (
    <section aria-labelledby="video-heading" className="flex flex-col gap-6">
      {(view.working ||
        view.tally === "standby" ||
        drawing ||
        recordings.some((r) => r.recording.state === "listening")) && <AutoRefresh seconds={5} />}
      <Link href="/videos" className="back-link">
        ← Estudio
      </Link>
      <Plate aside={view.time}>
        {documents ? "Aprobar guion" : video.stage === "in_review" ? "Aprobar video" : view.office}
      </Plate>
      <div className="flex items-start gap-4">
        {tab && <FolderTab {...tab} />}
        <div className="min-w-0">
          <h1 id="video-heading" className="text-2xl font-semibold tracking-tight text-balance">
            {video.title ?? video.topic}
          </h1>
          {video.title && <p className="mt-1 text-sm text-ink-faint">{video.topic}</p>}
        </div>
      </div>
      <Tally state={view.tally}>{view.status}</Tally>
      {similarity && <SimilarityNotes report={similarity} />}
      {documents && desk && (
        <ScriptDesk
          videoId={video.id}
          version={documents.version}
          desk={desk}
          style={video.style}
          drawing={drawing}
          paused={video.pausedAt !== null}
          voiceLeft={quota ? Math.max(0, quota.limit - quota.used) : null}
          voiceReused={documents.voiceReused}
          contribution={video.contribution ?? ""}
          recording={recording}
          recordings={recordings}
        />
      )}
      {video.stage === "script_review" && !documents && (
        <p role="alert" className="text-sm text-ink">
          Faltan documentos de este video o no se pueden leer: no se puede mostrar el guion.
        </p>
      )}
      {delivery && (
        <VideoDesk
          videoId={video.id}
          delivery={delivery}
          style={video.style}
          approved={video.stage === "approved"}
          paused={video.pausedAt !== null}
        />
      )}
      {finished && !delivery && (
        <p role="alert" className="text-sm text-ink">
          Faltan documentos de este video o no se pueden leer: no se puede mostrar.
        </p>
      )}
      {asked.length > 0 && (
        <GuideBrandProvider brandId={video.brandId}>
          <section aria-labelledby="asked-heading" className="flex flex-col gap-2">
            <h2 id="asked-heading" className="plate-text text-ink">
              Lo que le pediste al guion
            </h2>
            {asked.map((text) => (
              <AskedOfAi key={text} work="script" text={text} />
            ))}
          </section>
        </GuideBrandProvider>
      )}
      {stopped && video.pauseReason !== "provider_limit" && video.stage !== "archived" && (
        <RetryVideoForm videoId={video.id} label={video.failure ? "Reintentar" : "Retomar"} />
      )}
      {video.stage !== "archived" ? (
        <DiscardVideoButton videoId={video.id} />
      ) : (
        <p className="text-sm text-ink-dim">Este video está {stageLabel(video.stage)}.</p>
      )}
    </section>
  );
}
