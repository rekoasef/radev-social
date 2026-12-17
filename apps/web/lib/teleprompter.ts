// The teleprompter of «Guion para grabar» (ADR 0044, G2): how fast the text goes up. Pure, so it
// has tests; the component only moves the scroll.

/** The speeds the operator picks: ×1,0 is the pace of a talk (2,5 words a second). */
export const PROMPTER_SPEEDS = [0.6, 0.7, 0.8, 0.9, 1, 1.1, 1.2, 1.3, 1.4, 1.6] as const;
/** Letter sizes, in px (the smallest still reads at arm's length on a phone). */
export const PROMPTER_SIZES = [32, 42, 54, 68] as const;

/**
 * Pixels a second so that `distance` (from the first line to the last on the reading line) goes
 * by in the time the text takes to say, at that speed.
 */
export function prompterPixelsPerSecond(input: {
  distance: number;
  spokenSeconds: number;
  speed: number;
}): number {
  const seconds = Math.max(1, input.spokenSeconds) / input.speed;
  return Math.max(0, input.distance) / seconds;
}

/** How long it takes to read it all at that speed, in seconds. */
export const prompterSeconds = (spokenSeconds: number, speed: number) =>
  Math.round(Math.max(1, spokenSeconds) / speed);

/** The next speed or size up or down, staying inside the list. */
export function step<T extends number>(list: readonly T[], current: number, by: 1 | -1): T {
  const index = list.findIndex((value) => value >= current - 1e-9);
  const at = index === -1 ? list.length - 1 : index;
  const next = Math.min(list.length - 1, Math.max(0, at + by));
  return list[next] as T;
}

/** «×1,0», as it is said here. */
export const speedLabel = (speed: number) => `×${speed.toFixed(1).replace(".", ",")}`;
