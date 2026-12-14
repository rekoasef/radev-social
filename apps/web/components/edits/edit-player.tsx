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
// it draws something, so a click on the video still plays and pauses. With `fill`, it takes as
// much of its box as fits without changing its shape (the workspace's center); Space is then the
// workspace's, not the player's.

export function EditPlayer({
  props,
  playerRef,
  overlay,
  fill = false,
}: {
  props: EditVideoProps;
  playerRef: RefObject<PlayerRef | null>;
  overlay?: ReactNode;
  fill?: boolean;
}) {
  const { width, height } = editVideoSize(props.format);
  const vertical = height > width;
  const player = (
    <>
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
        spaceKeyToPlayOrPause={!fill}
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
    </>
  );

  if (fill) {
    return (
      <div className="flex h-full w-full items-center justify-center [container-type:size]">
        <div
          className="relative overflow-hidden rounded-md bg-black ring-1 ring-bezel"
          style={{ width: `min(100cqw, calc(100cqh * ${width} / ${height}))` }}
        >
          {player}
        </div>
      </div>
    );
  }
  return (
    <div
      className={`relative overflow-hidden rounded-md border border-bezel bg-black ${vertical ? "mx-auto w-full max-w-[min(100%,calc(70vh*9/16))]" : "w-full"}`}
    >
      {player}
    </div>
  );
}
