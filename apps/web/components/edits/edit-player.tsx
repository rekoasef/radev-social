"use client";

import {
  EditVideo,
  type EditVideoProps,
  editVideoFrames,
  editVideoSize,
} from "@radev/video/render/edit";
import { Player, type PlayerRef } from "@remotion/player";
import type { ComponentType, ReactNode, RefObject } from "react";

// The cut, drawn live in the browser by the same composition the worker renders (ADR 0037): what
// is seen here is what comes out. It plays the editor's light copies; the web renders nothing
// (rule 5). `overlay` goes on top (the handle to move a text); it only catches the pointer where
// it draws something, so a click on the video still plays and pauses. With `fill`, it takes as
// much of its box as fits without changing its shape (the workspace's center); Space is then the
// workspace's, not the player's.

type PlayerOptions = {
  playerRef: RefObject<PlayerRef | null>;
  overlay?: ReactNode;
  fill?: boolean;
};

export function EditPlayer({ props, ...options }: PlayerOptions & { props: EditVideoProps }) {
  return (
    <StudioPlayer
      component={EditVideo}
      props={props}
      frames={editVideoFrames(props.plan)}
      size={editVideoSize(props.format)}
      {...options}
    />
  );
}

/** The player itself, for any composition of packages/video. */
export function StudioPlayer<Props extends Record<string, unknown>>({
  component,
  props,
  frames,
  size,
  playerRef,
  overlay,
  fill = false,
  room = "70vh",
}: PlayerOptions & {
  component: ComponentType<Props>;
  props: Props;
  frames: number;
  size: { width: number; height: number };
  /** How tall a vertical video can be (CSS). */
  room?: string;
}) {
  const { width, height } = size;
  const vertical = height > width;
  const player = (
    <>
      <Player
        ref={playerRef}
        component={component}
        inputProps={props}
        durationInFrames={Math.max(1, frames)}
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
      className="relative mx-auto w-full overflow-hidden rounded-md border border-bezel bg-black"
      style={vertical ? { maxWidth: `min(100%, calc((${room}) * 9 / 16))` } : undefined}
    >
      {player}
    </div>
  );
}
