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

/** Bigger than this, a recording is not kept in memory: it plays from the server, as it comes. */
const IN_MEMORY = 200 * 1024 * 1024;

/**
 * The recordings of an edit, whole in the browser's memory: each cut opens its video again, and
 * asking the server every time left the player waiting on every cut (2026-12-30). From each address
 * to the one in memory; what is not there yet, or did not come, plays from the server. They come in
 * while the player is stopped, so nothing reloads in the middle of playing.
 */
export function useInMemory(
  urls: string[],
  playerRef: RefObject<PlayerRef | null>,
): ReadonlyMap<string, string> {
  const [ready, setReady] = useState<ReadonlyMap<string, string>>(new Map());
  const key = [...new Set(urls)].sort().join("\n");
  useEffect(() => {
    const stop = new AbortController();
    const made: string[] = [];
    let timer: ReturnType<typeof setTimeout> | undefined;
    const load = async () => {
      const found = new Map<string, string>();
      for (const url of key.split("\n").filter(Boolean)) {
        const response = await fetch(url, { signal: stop.signal });
        if (!response.ok || Number(response.headers.get("Content-Length")) > IN_MEMORY) {
          await response.body?.cancel();
          continue;
        }
        const blob = await response.blob();
        if (stop.signal.aborted) return;
        const local = URL.createObjectURL(blob);
        made.push(local);
        found.set(url, local);
      }
      const show = () => {
        if (playerRef.current?.isPlaying()) timer = setTimeout(show, 250);
        else setReady(found);
      };
      if (found.size > 0) show();
    };
    // Without it the video plays from the server, as before.
    load().catch(() => {});
    return () => {
      stop.abort();
      clearTimeout(timer);
      for (const url of made) URL.revokeObjectURL(url);
      setReady(new Map());
    };
  }, [key, playerRef]);
  return ready;
}
