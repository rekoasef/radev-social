// Where the face is all along a recording (ADR 0053, D2), so the camera follows a person who leans,
// comes closer or goes to a side. The worker finds it (a small model, on the CPU); here, how often to
// look, how to smooth it and where it is on a second. No I/O.
import { z } from "zod";

/** The face's center, across and down, and its height: from 0 to 1 of the recording. */
export const faceSampleSchema = z.object({
  at: z.number().nonnegative(),
  x: z.number().min(0).max(1),
  y: z.number().min(0).max(1),
  h: z.number().positive(),
});
export type FaceSample = z.infer<typeof faceSampleSchema>;

const PER_SECOND = 4;
const MOST_SAMPLES = 1200;

/** How many times per second to look for the face: a long recording, fewer. */
export const faceRate = (seconds: number) =>
  Math.min(PER_SECOND, MOST_SAMPLES / Math.max(1, seconds));

/** With the face in fewer of the looks than this, it is not somebody talking to the camera. */
const LEAST_FOUND = 0.5;

/** The faces found, or null if they are too few to follow. */
export const usableTrack = (samples: readonly FaceSample[], looks: number): FaceSample[] | null =>
  looks > 0 && samples.length / looks >= LEAST_FOUND ? [...samples] : null;

/** How soft the camera follows (seconds): it goes with the person, not with every nod. */
const SOFT_SECONDS = 0.45;

/** Each sample as the average of the ones around it, the nearest counting the most. */
export function smoothTrack(samples: readonly FaceSample[]): FaceSample[] {
  return samples.map(({ at }) => {
    let [weight, x, y, h] = [0, 0, 0, 0];
    for (const near of samples) {
      const away = (near.at - at) / SOFT_SECONDS;
      if (Math.abs(away) > 3) continue;
      const w = Math.exp(-(away ** 2) / 2);
      weight += w;
      x += near.x * w;
      y += near.y * w;
      h += near.h * w;
    }
    return { at, x: x / weight, y: y / weight, h: h / weight };
  });
}

/** The face on a second: between the two samples around it, or the nearest at the ends. */
export function faceOnTrack(track: readonly FaceSample[], second: number): FaceSample | null {
  let low = 0;
  let high = track.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if ((track[middle]?.at ?? 0) <= second) low = middle + 1;
    else high = middle;
  }
  const [before, after] = [track[low - 1], track[low]];
  if (!before || !after) return before ?? after ?? null;
  const p = (second - before.at) / (after.at - before.at);
  const mix = (a: number, b: number) => a + (b - a) * p;
  return {
    at: second,
    x: mix(before.x, after.x),
    y: mix(before.y, after.y),
    h: mix(before.h, after.h),
  };
}
