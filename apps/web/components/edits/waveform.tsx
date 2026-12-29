"use client";

import { useEffect, useRef, useState } from "react";

// The wave of an audio file, for the timeline's voice and music tracks: the browser decodes the
// file once (Web Audio) and keeps its loudest sample every 1/100 s; the canvas draws it at any zoom.

export type Wave = { peaks: Float32Array; rate: number; seconds: number };

const RATE = 100;
const cache = new Map<string, Promise<Wave | null>>();

async function decode(src: string): Promise<Wave | null> {
  try {
    const response = await fetch(src);
    if (!response.ok) return null;
    const data = await response.arrayBuffer();
    const context = new OfflineAudioContext(1, 1, 44_100);
    const audio = await context.decodeAudioData(data);
    const channel = audio.getChannelData(0);
    const per = Math.max(1, Math.floor(audio.sampleRate / RATE));
    const peaks = new Float32Array(Math.ceil(channel.length / per));
    let loudest = 0;
    for (let i = 0; i < peaks.length; i++) {
      let max = 0;
      const end = Math.min(channel.length, (i + 1) * per);
      for (let j = i * per; j < end; j++) {
        const v = Math.abs(channel[j] ?? 0);
        if (v > max) max = v;
      }
      peaks[i] = max;
      if (max > loudest) loudest = max;
    }
    // Normalized: a quiet file still shows its shape; the volume is drawn apart (`gain`).
    if (loudest > 0) for (let i = 0; i < peaks.length; i++) peaks[i] = (peaks[i] ?? 0) / loudest;
    return { peaks, rate: RATE, seconds: audio.duration };
  } catch {
    return null;
  }
}

/** The wave of `src` (null while it loads, or if it cannot be read). */
export function useWaveform(src: string | null): Wave | null {
  const [wave, setWave] = useState<{ src: string; wave: Wave | null } | null>(null);
  useEffect(() => {
    if (!src) return;
    let alive = true;
    let pending = cache.get(src);
    if (!pending) {
      pending = decode(src);
      cache.set(src, pending);
    }
    pending.then((w) => alive && setWave({ src, wave: w }));
    return () => {
      alive = false;
    };
  }, [src]);
  return wave && wave.src === src ? wave.wave : null;
}

/** Draws the wave over `width` px at `pps` px per second; with `loop`, it starts again at its end. */
export function Waveform({
  wave,
  width,
  height,
  pps,
  color,
  gain = 1,
  loop,
  from = 0,
}: {
  wave: Wave;
  width: number;
  height: number;
  pps: number;
  color: string;
  gain?: number;
  loop: boolean;
  /** The second of the file where the drawing starts. */
  from?: number;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const el = canvas.current;
    if (!el) return;
    // Very wide canvases fail: past 16 000 px it draws at 1×.
    const ratio = width * window.devicePixelRatio > 16_000 ? 1 : window.devicePixelRatio;
    const w = Math.max(1, Math.min(32_000, Math.round(width * ratio)));
    el.width = w;
    el.height = Math.round(height * ratio);
    const ctx = el.getContext("2d");
    if (!ctx) return;
    ctx.clearRect(0, 0, el.width, el.height);
    ctx.fillStyle = color;
    ctx.globalAlpha = 0.75;
    const mid = el.height / 2;
    const n = wave.peaks.length;
    for (let x = 0; x < w; x++) {
      let at = from + x / ratio / pps;
      if (loop && wave.seconds > 0) at %= wave.seconds;
      else if (at >= wave.seconds) break;
      const i = Math.min(n - 1, Math.floor(at * wave.rate));
      const next = Math.min(n - 1, Math.floor((at + 1 / ratio / pps) * wave.rate));
      let peak = 0;
      for (let k = i; k <= Math.max(i, next); k++) peak = Math.max(peak, wave.peaks[k] ?? 0);
      const h = Math.max(1, peak * Math.min(1, gain) * (el.height - 2));
      ctx.fillRect(x, mid - h / 2, 1, h);
    }
  }, [wave, width, height, pps, color, gain, loop, from]);
  return (
    <canvas
      ref={canvas}
      aria-hidden
      className="pointer-events-none absolute inset-0"
      style={{ width, height }}
    />
  );
}
