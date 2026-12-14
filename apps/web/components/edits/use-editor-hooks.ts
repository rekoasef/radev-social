"use client";

import type { PlayerRef } from "@remotion/player";
import { type RefObject, useEffect, useState, useSyncExternalStore } from "react";

// Small hooks of the editor: whether the screen is a computer's (the workspace) and the player's
// current frame (only the parts that move with it read it, so the rest does not redraw 30 times a
// second).

const WIDE = "(min-width: 1024px)";

/** True on a computer's screen, false on a phone; null on the server (not known yet). */
export function useWide(): boolean | null {
  return useSyncExternalStore(
    (onChange) => {
      const query = window.matchMedia(WIDE);
      query.addEventListener("change", onChange);
      return () => query.removeEventListener("change", onChange);
    },
    () => window.matchMedia(WIDE).matches,
    () => null,
  );
}

/** The frame the player is on, playing or jumping, and whether it is playing. */
export function usePlayerFrame(playerRef: RefObject<PlayerRef | null>) {
  const [state, setState] = useState({ frame: 0, playing: false });
  useEffect(() => {
    const player = playerRef.current;
    if (!player) return;
    const update = (event: { detail: { frame: number } }) =>
      setState({ frame: event.detail.frame, playing: player.isPlaying() });
    const play = () => setState((s) => ({ ...s, playing: true }));
    const pause = () => setState((s) => ({ ...s, playing: false }));
    player.addEventListener("frameupdate", update);
    player.addEventListener("seeked", update);
    player.addEventListener("play", play);
    player.addEventListener("pause", pause);
    return () => {
      player.removeEventListener("frameupdate", update);
      player.removeEventListener("seeked", update);
      player.removeEventListener("play", play);
      player.removeEventListener("pause", pause);
    };
  }, [playerRef]);
  return state;
}
