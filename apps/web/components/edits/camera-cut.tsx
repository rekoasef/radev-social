"use client";

import { CameraVideo, cameraVideoFrames, cameraVideoSize } from "@radev/video/render/camera";
import type { PlayerRef } from "@remotion/player";
import { TriangleAlert } from "lucide-react";
import { useRef } from "react";
import type { CameraCutView } from "@/lib/camera-cut";
import { AskAi } from "./edit-panels";
import { StudioPlayer } from "./edit-player";

// The AI's cut of an on-camera video (ADR 0037, C2): it plays with the recording's own voice and the
// takes over it; next to it, what stayed. A phrase plays from there. What to change is asked
// to the AI; changing it by hand comes with C3.

const seconds = (n: number) => n.toFixed(1).replace(".", ",");

export function CameraCut({ editId, cut }: { editId: string; cut: CameraCutView }) {
  const player = useRef<PlayerRef>(null);
  return (
    <div className="flex flex-col gap-8">
      <div className="grid gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
        <div className="flex flex-col gap-3 lg:sticky lg:top-28 lg:self-start">
          <StudioPlayer
            component={CameraVideo}
            props={cut.player}
            frames={cameraVideoFrames(cut.player)}
            size={cameraVideoSize(cut.player.format)}
            playerRef={player}
          />
          <p className="text-sm text-ink-dim">
            Quedan {seconds(cut.seconds)} s de los {seconds(cut.recordingSeconds)} que grabaste.
          </p>
        </div>

        <div className="flex flex-col gap-6">
          {cut.doubts.length > 0 && (
            <section aria-labelledby="doubts-heading" className="flex flex-col gap-2">
              <h3
                id="doubts-heading"
                className="flex items-center gap-2 text-sm font-medium text-tally-amber"
              >
                <TriangleAlert size={15} aria-hidden />
                Para revisar
              </h3>
              <ul className="flex flex-col gap-1 text-sm text-ink">
                {cut.doubts.map((doubt) => (
                  <li key={doubt}>{doubt}</li>
                ))}
              </ul>
            </section>
          )}
          <section aria-labelledby="kept-heading" className="flex flex-col gap-2">
            <h3 id="kept-heading" className="studio-heading">
              Lo que quedó
            </h3>
            <p className="text-sm text-ink-dim">{cut.idea}</p>
            {cut.request && <p className="text-sm text-ink-dim">Le pediste: «{cut.request}»</p>}
            <ol className="divide-y divide-bezel rounded-md border border-bezel bg-panel">
              {cut.lines.map((line) => (
                <li key={line.frame}>
                  <button
                    type="button"
                    onClick={() => {
                      player.current?.seekTo(line.frame);
                      player.current?.play();
                    }}
                    className="grid w-full grid-cols-[3rem_minmax(0,1fr)] gap-3 px-4 py-2.5 text-left text-sm hover:bg-panel-raised"
                  >
                    <span className="timecode text-xs leading-5 text-ink-faint">{line.at}</span>
                    <span className="flex flex-col gap-1">
                      <span className="text-ink">{line.text}</span>
                      {line.covers.map((cover) => (
                        <span key={cover.words} className="text-xs text-ink-dim">
                          <span className="timecode">{cover.ref}</span> en «{cover.words}»:{" "}
                          {cover.shows}
                          {cover.related && " (algo relacionado, no lo mismo)"}
                        </span>
                      ))}
                    </span>
                  </button>
                </li>
              ))}
            </ol>
          </section>
          <AskAi
            editId={editId}
            dirty={false}
            placeholder="Ej.: más corto, sacá la parte del precio y dejá la segunda vez que explica el logo."
          />
        </div>
      </div>

      <section aria-labelledby="removed-heading" className="flex flex-col gap-2">
        <h3 id="removed-heading" className="studio-heading">
          Lo que sacó
        </h3>
        {cut.removed.length > 0 && (
          <ul className="flex list-disc flex-col gap-1 pl-5 text-sm text-ink">
            {cut.removed.map((reason) => (
              <li key={reason}>{reason}</li>
            ))}
          </ul>
        )}
        <details>
          <summary className="cursor-pointer text-sm text-ink-dim">
            Ver la grabación entera, con lo que se sacó tachado
          </summary>
          <ol className="mt-3 divide-y divide-bezel rounded-md border border-bezel bg-panel">
            {cut.phrases.map((phrase, i) => (
              <li
                // biome-ignore lint/suspicious/noArrayIndexKey: the recording's phrases never move
                key={i}
                className="grid grid-cols-[3rem_minmax(0,1fr)] gap-3 px-4 py-2 text-sm"
              >
                <span className="timecode text-xs leading-5 text-ink-faint">{phrase.at}</span>
                <span>
                  {phrase.runs.map((run, j) =>
                    run.kept ? (
                      // biome-ignore lint/suspicious/noArrayIndexKey: same
                      <span key={j} className="text-ink">
                        {run.text}{" "}
                      </span>
                    ) : (
                      // biome-ignore lint/suspicious/noArrayIndexKey: same
                      <del key={j} className="text-ink-faint">
                        {run.text}{" "}
                      </del>
                    ),
                  )}
                </span>
              </li>
            ))}
          </ol>
        </details>
      </section>
    </div>
  );
}
