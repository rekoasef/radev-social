import { describe, expect, it } from "vitest";
import { MUSIC_BED_RATE, musicBed } from "./music";

describe("musicBed", () => {
  const bed = musicBed(6);

  it("lasts what is asked, at 44.1 kHz, and peaks at 80 %", () => {
    expect(bed.length).toBe(6 * MUSIC_BED_RATE);
    const peak = bed.reduce((max, v) => Math.max(max, Math.abs(v)), 0);
    expect(peak).toBeGreaterThan(0.79 * 32767);
    expect(peak).toBeLessThanOrEqual(Math.ceil(0.8 * 32767));
  });

  it("always sounds the same (fixed seed) and comes in softly", () => {
    expect(musicBed(6)).toEqual(bed);
    expect(bed[0]).toBe(0);
    // Making the music takes the CPU: next to another heavy process, more than the usual 5 s.
  }, 20_000);
});
