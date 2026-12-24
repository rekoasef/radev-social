"use client";

import { type CameraSoundMake, makeEffects, makeMusic, musicPeak, wavBytes } from "@radev/video";
import { useEffect, useState } from "react";

// The music and the effects of an on-camera video in the panel (ADR 0037, C4c): the browser makes
// them from the same numbers the worker uses for the render, and the player plays them from memory
// (`blob:` URLs). Made again a moment after the cut stops changing; the first time takes about a
// second, the next ones a fraction (the notes are kept).

const WAIT_MS = 500;

export type CameraSoundFiles = { music: string | null; effects: string | null };

export function useCameraSound(make: CameraSoundMake): CameraSoundFiles {
  const [files, setFiles] = useState<CameraSoundFiles>({ music: null, effects: null });
  const key = JSON.stringify(make);

  useEffect(() => {
    let urls: string[] = [];
    const timer = window.setTimeout(() => {
      const wanted: CameraSoundMake = JSON.parse(key);
      const url = (bytes: Uint8Array<ArrayBuffer>) => {
        const made = URL.createObjectURL(new Blob([bytes], { type: "audio/wav" }));
        urls.push(made);
        return made;
      };
      setFiles({
        music: wanted.music
          ? url(wavBytes(makeMusic(wanted.music), musicPeak(wanted.music.track)))
          : null,
        effects: wanted.effects
          ? url(wavBytes(makeEffects(wanted.effects, wanted.seconds, wanted.kit)))
          : null,
      });
    }, WAIT_MS);
    return () => {
      window.clearTimeout(timer);
      // The player keeps the old ones until the new ones arrive: let them go a bit later.
      const old = urls;
      window.setTimeout(() => {
        for (const u of old) URL.revokeObjectURL(u);
      }, WAIT_MS * 4);
      urls = [];
    };
  }, [key]);

  return files;
}
