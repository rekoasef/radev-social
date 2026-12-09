"use client";

import {
  EditVideo,
  type EditVideoProps,
  editVideoFrames,
  editVideoSize,
} from "@radev/video/render/edit";
import { Player, type PlayerRef } from "@remotion/player";
import { useEffect, useRef } from "react";

// The cut, drawn live in the browser by the same composition the worker renders (ADR 0037): what
// is seen here is what comes out. It plays the editor's light copies; the web renders nothing
// (rule 5).

/** A jump asked from outside; `key` changes on every click, so the same scene twice jumps twice. */
export type EditSeek = { frame: number; key: number };

export function EditPlayer({ props, seek }: { props: EditVideoProps; seek?: EditSeek | null }) {
  const player = useRef<PlayerRef>(null);
  const { width, height } = editVideoSize(props.format);
  const vertical = height > width;

  // A click on a scene jumps the player to its start.
  useEffect(() => {
    if (seek) player.current?.seekTo(seek.frame);
  }, [seek]);

  return (
    <div
      className={`overflow-hidden rounded-md border border-bezel bg-black ${vertical ? "mx-auto w-full max-w-[min(100%,calc(70vh*9/16))]" : "w-full"}`}
    >
      <Player
        ref={player}
        component={EditVideo}
        inputProps={props}
        durationInFrames={Math.max(1, editVideoFrames(props.plan))}
        fps={30}
        compositionWidth={width}
        compositionHeight={height}
        style={{ width: "100%", aspectRatio: `${width} / ${height}` }}
        controls
        clickToPlay
        doubleClickToFullscreen
        spaceKeyToPlayOrPause
        bufferStateDelayInMilliseconds={300}
        acknowledgeRemotionLicense
      />
    </div>
  );
}
