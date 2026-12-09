"use client";

import {
  EditVideo,
  type EditVideoProps,
  editVideoFrames,
  editVideoSize,
} from "@radev/video/render/edit";
import { Player, type PlayerRef } from "@remotion/player";
import type { ReactNode, RefObject } from "react";

// The cut, drawn live in the browser by the same composition the worker renders (ADR 0037): what
// is seen here is what comes out. It plays the editor's light copies; the web renders nothing
// (rule 5). `overlay` goes on top (the handle to move a text); it only catches the pointer where
// it draws something, so a click on the video still plays and pauses.

export function EditPlayer({
  props,
  playerRef,
  overlay,
}: {
  props: EditVideoProps;
  playerRef: RefObject<PlayerRef | null>;
  overlay?: ReactNode;
}) {
  const { width, height } = editVideoSize(props.format);
  const vertical = height > width;

  return (
    <div
      className={`relative overflow-hidden rounded-md border border-bezel bg-black ${vertical ? "mx-auto w-full max-w-[min(100%,calc(70vh*9/16))]" : "w-full"}`}
    >
      <Player
        ref={playerRef}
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
      {overlay ? (
        <div
          className="pointer-events-none absolute inset-x-0 top-0"
          style={{ aspectRatio: `${width} / ${height}` }}
        >
          {overlay}
        </div>
      ) : null}
    </div>
  );
}
