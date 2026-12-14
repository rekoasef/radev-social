// Draws the same scenes of a local video with each editing style (ADR 0040), to design and compare
// styles without spending tokens or voice: it reads the video's script, images and voice from the
// local database and media folder, and only renders.
//
//   pnpm --filter @radev/video-worker styles:preview <video id> [--scenes 1,4] [--format 9x16|16x9]
//        [--styles archivo,noticiero] [--clip] [--out <folder>]
//
// Without --clip: the still frame of each scene (what Verificación sees), one per style, and a sheet
// with the styles side by side. With --clip: also a short MP4 of those scenes with their voice.
import { spawn } from "node:child_process";
import { mkdir, readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { VIDEO_STYLES, type VideoStyle } from "@radev/core";
import { createDb, getCurrentVideoDocument, resolveMediaPath } from "@radev/db";
import {
  FRAME_FORMATS,
  type FrameFormat,
  frameProps,
  imagesDocSchema,
  scriptSchema,
  shortCredit,
  voiceDocSchema,
} from "@radev/video";
import type { PhotoVideoProps } from "@radev/video/render";
import { type RenderJob, remotionRenderer, type StillJob } from "./remotion";

function fail(message: string): never {
  process.stderr.write(`\n${message}\n`);
  process.exit(1);
}

function parseArgs(argv: string[]) {
  let id: string | undefined;
  let scenes: number[] | undefined;
  let format: FrameFormat = "9x16";
  let styles: VideoStyle[] = [...VIDEO_STYLES];
  let clip = false;
  let out = join(homedir(), "radev-videos", "estilos");
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--scenes") scenes = (argv[++i] ?? "").split(",").map(Number);
    else if (arg === "--format") {
      const value = argv[++i];
      if (!FRAME_FORMATS.some((f) => f === value)) fail(`--format: ${FRAME_FORMATS.join(", ")}`);
      format = value as FrameFormat;
    } else if (arg === "--styles") {
      const values = (argv[++i] ?? "").split(",");
      const unknown = values.filter((v) => !VIDEO_STYLES.some((s) => s === v));
      if (unknown.length) fail(`--styles: ${VIDEO_STYLES.join(", ")} (no existe ${unknown})`);
      styles = values as VideoStyle[];
    } else if (arg === "--clip") clip = true;
    else if (arg === "--out") out = argv[++i] ?? out;
    else if (arg && !arg.startsWith("--")) id = arg;
  }
  if (!id) {
    fail(
      "Uso: styles:preview <id del video> [--scenes 1,4] [--format 9x16|16x9] [--styles archivo,noticiero] [--clip] [--out <carpeta>]",
    );
  }
  return { id, scenes, format, styles, clip, out };
}

const run = (cmd: string, args: string[]) =>
  new Promise<void>((resolve, reject) => {
    const child = spawn(cmd, args, { stdio: "ignore" });
    child.on("error", reject);
    child.on("close", (code) => (code === 0 ? resolve() : reject(new Error(`${cmd}: ${code}`))));
  });

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const { db, pool } = createDb();
  try {
    const read = async (kind: "script" | "images" | "voice") =>
      (await getCurrentVideoDocument(db, args.id, kind))?.data ?? null;
    const script = scriptSchema.parse(await read("script"));
    const { candidates } = imagesDocSchema.parse(await read("images"));
    const publicDir = resolveMediaPath(`videos/${args.id}`);
    if (!publicDir) fail("No encuentro la carpeta del video (MEDIA_DIR).");

    // By default: the first scene and the first one with a graphic, to see captions and panels.
    const withGraphic = script.scenes.findIndex((s) => s.graphics.length > 0);
    const picked = args.scenes ?? [...new Set([1, withGraphic + 1 || 2])];
    const scenes = picked.map((n) => {
      const scene = script.scenes[n - 1];
      const candidate = candidates.find((c) => c.id === scene?.image);
      if (!scene || !candidate) fail(`La escena ${n} no existe o no tiene imagen.`);
      return { n, scene, candidate };
    });

    const out = join(args.out, args.id.slice(0, 8));
    await mkdir(out, { recursive: true });
    const stills: StillJob[] = scenes.flatMap(({ n, scene, candidate }) =>
      args.styles.map((style) => ({
        composition: "frame" as const,
        props: frameProps(scene, candidate, args.format, style),
        publicDir,
        outFile: join(out, `escena-${n}-${style}-${args.format}.jpg`),
      })),
    );
    process.stdout.write(`Dibujando ${stills.length} cuadros en ${out}…\n`);
    await remotionRenderer.renderStills(stills);

    // One sheet per scene: the styles side by side (ffmpeg, already needed by the worker).
    for (const { n } of scenes) {
      const inputs = args.styles.flatMap((style) => [
        "-i",
        join(out, `escena-${n}-${style}-${args.format}.jpg`),
      ]);
      const sheet = join(out, `escena-${n}-comparacion-${args.format}.jpg`);
      const filter = args.styles.length > 1 ? `hstack=inputs=${args.styles.length}` : "null";
      await run("ffmpeg", ["-y", "-loglevel", "error", ...inputs, "-filter_complex", filter, sheet])
        .then(() => process.stdout.write(`  ${sheet}\n`))
        .catch(() => process.stdout.write("  (sin ffmpeg: quedan los cuadros sueltos)\n"));
    }

    if (args.clip) {
      const voice = voiceDocSchema.parse(await read("voice"));
      const voices: PhotoVideoProps["voices"] = [];
      const shots: PhotoVideoProps["shots"] = [];
      for (const { n, scene, candidate } of scenes) {
        const take = voice.scenes[n - 1];
        if (!take) fail(`La escena ${n} no tiene voz.`);
        const words = JSON.parse(await readFile(join(publicDir, take.words), "utf8"));
        voices.push({ audio: take.audio, words, frames: take.frames });
        shots.push({
          voice: voices.length - 1,
          image: candidate.file,
          aspect: candidate.height / candidate.width,
          from: scene.from,
          to: scene.to,
          credit: shortCredit(candidate, scene.caption),
          whole: scene.whole,
          highlight: scene.highlight,
          graphics: scene.graphics,
          tail: scene.tail,
        });
      }
      const jobs: RenderJob[] = args.styles.map((style) => ({
        props: { voices, shots, format: args.format, style },
        publicDir,
        outFile: join(out, `clip-${style}-${args.format}.mp4`),
      }));
      process.stdout.write(`Renderizando ${jobs.length} clips…\n`);
      await remotionRenderer.renderAll(jobs);
      for (const job of jobs) process.stdout.write(`  ${job.outFile}\n`);
    }
  } finally {
    await pool.end();
  }
}

main().catch((error) => fail(error instanceof Error ? error.message : String(error)));
