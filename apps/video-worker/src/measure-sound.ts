import { spawn } from "node:child_process";
import type { SoundMeasure } from "@radev/video";
import type { Logger } from "./logger";

// The sound of a cut, measured for its check (ADR 0051): how loud it will be once exported (after the
// same loudness pass as `editLoudnessArgs`) and what Whisper understands in it, music included.

export async function measureSound(
  wav: string,
  listen: (path: string) => Promise<{ word: string; start: number }[]>,
  log: Pick<Logger, "warn">,
): Promise<SoundMeasure> {
  const { loudness, peak } = parseLoudness(await loudnessReport(wav));
  // Without Whisper (a machine without it) the rest is still worth it.
  const heard = await listen(wav).catch((error) => {
    log.warn("sound not listened to", { error: error instanceof Error ? error.message : error });
    return null;
  });
  return { loudness, peak, heard };
}

/** The summary that ffmpeg's `ebur128` prints at the end. */
export function parseLoudness(report: string): Pick<SoundMeasure, "loudness" | "peak"> {
  const summary = report.slice(report.lastIndexOf("Summary:"));
  const read = (pattern: RegExp) => {
    const value = Number(pattern.exec(summary)?.[1] ?? Number.NaN);
    return Number.isFinite(value) ? value : null;
  };
  return { loudness: read(/I:\s+(-?[\d.]+) LUFS/), peak: read(/Peak:\s+(-?[\d.]+) dBFS/) };
}

function loudnessReport(wav: string): Promise<string> {
  const filter = "loudnorm=I=-14:TP=-1.5:LRA=11,ebur128=peak=true";
  return new Promise((resolve, reject) => {
    const child = spawn(
      "ffmpeg",
      ["-hide_banner", "-nostats", "-i", wav, "-af", filter, "-f", "null", "-"],
      { stdio: ["ignore", "ignore", "pipe"] },
    );
    const err: Buffer[] = [];
    child.stderr.on("data", (chunk: Buffer) => err.push(chunk));
    child.on("error", (error) => reject(new Error(`No se pudo correr ffmpeg: ${error.message}`)));
    child.on("close", (code) => {
      const text = Buffer.concat(err).toString();
      if (code === 0) resolve(text);
      else reject(new Error(`ffmpeg terminó con ${code}: ${text.slice(-300)}`));
    });
  });
}
