import { crc32, deflateSync, inflateSync } from "node:zlib";
import {
  behindBlock,
  behindRuns,
  type CameraVideoProps,
  cleanHead,
  EDIT_FPS,
  EDIT_SIZE,
  faceAt,
  faceOnTrack,
  type Matte,
  matteSize,
  panelMask,
  personAt,
  placeBehind,
  underFace,
} from "@radev/video";
import type { Logger } from "../logger";
import type { CutOut } from "../matte";

// The big words behind the person (ADR 0037, C7), before the render: the person is cut out of the
// frames of each text only, and with that the text finds its place over the head. A text that would
// be too covered, or a cut out that fails, leaves the text in front: the video comes out the same.

/** Inside the edit's folder; it is thrown away after the render. */
export const MASKS_FOLDER = "masks";

/** Covered up to here, a text with nowhere else to go stays behind the person. */
const STILL_READ = 0.3;

export type BehindDeps = {
  makeDir(path: string): Promise<void>;
  write(path: string, bytes: Uint8Array): Promise<void>;
  read(path: string): Promise<Uint8Array>;
  exists(path: string): Promise<boolean>;
  absolute(path: string): string;
  ffmpeg(args: readonly string[]): Promise<unknown>;
  /** Loads the model for `work`; it gets null if there is none. */
  withCutOut<T>(work: (cutOut: CutOut | null) => Promise<T>): Promise<T>;
  log: Logger;
};

export async function placeTextsBehind(
  deps: BehindDeps,
  input: {
    props: CameraVideoProps;
    /** The edit's folder in MEDIA_DIR and the recordings' copies, as in `props.people`. */
    folder: string;
    recordings: readonly { file: string; width: number; height: number }[];
    /** The folder for the cut out person, inside the edit's. */
    masks?: string;
  },
): Promise<CameraVideoProps> {
  const { props, folder, recordings, masks: root = MASKS_FOLDER } = input;
  if (props.behind.length === 0) return props;
  const started = Date.now();
  try {
    return await deps.withCutOut(async (cutOut) => {
      if (!cutOut) return props;
      const behind: CameraVideoProps["behind"] = [];
      for (const [i, text] of props.behind.entries()) {
        // A text never goes past its recording (`cameraVideoProps`).
        const person = personAt(props, text.from);
        const recording = person && recordings[props.people.indexOf(person)];
        if (!person?.face || !recording) {
          behind.push(text);
          continue;
        }
        const size = matteSize(recording);
        const masks = `${root}/${i}`;
        await deps.makeDir(`${folder}/${masks}`);
        const mattes: Matte[] = [];
        for (const run of behindRuns(props.pieces, text)) {
          const kept = `${folder}/${CUTOUT_FOLDER}/${person.asset}`;
          mattes.push(...(await mattesOf(deps, cutOut, { file: recording.file, size, run, kept })));
        }
        const place = placeBehind(
          behindBlock(text.text, props.type, EDIT_SIZE[props.format]),
          mattes,
          person.fill,
          EDIT_SIZE[props.format],
        );
        // In front, it goes under the chin if there is room before the captions. If there is not,
        // some letters covered are better than a text over the face.
        const { captions, format, type } = props;
        const frame = EDIT_SIZE[format];
        const under = place?.behind
          ? null
          : underFace(
              faceAt(props, text.from + Math.floor(text.frames / 2)),
              behindBlock(text.text, type, frame).height / frame.height,
              captions.settings.show ? captions.settings.y - 0.05 : 0.85,
            );
        const goesBehind =
          place !== null && (place.behind || (under === null && place.hidden <= STILL_READ));
        deps.log.info("text placed", {
          text: text.text,
          behind: goesBehind,
          hidden: place ? Math.round(place.hidden * 100) / 100 : null,
        });
        if (goesBehind) {
          for (const [f, matte] of mattes.entries()) {
            await deps.write(`${folder}/${masks}/${f}.png`, maskPng(matte));
          }
        }
        behind.push({
          ...text,
          top: under ?? place?.top ?? text.top,
          masks: goesBehind ? masks : null,
        });
      }
      deps.log.info("person cut out", {
        texts: behind.length,
        inFront: behind.filter((b) => !b.masks).length,
        ms: Date.now() - started,
      });
      return { ...props, behind };
    });
  } catch (error) {
    deps.log.warn("person not cut out: the texts go in front", {
      error: error instanceof Error ? error.message : error,
    });
    return props;
  }
}

/** The person cut out, for the panel and the big texts, kept from one export to the next. */
export const CUTOUT_FOLDER = "cutout";
/** Frames cut out at once: raw, a lot of them do not fit in memory. */
const CUTOUT_BATCH = 60;

/**
 * The person in front of the panel: a mask per frame of the recording, in the edit's folder. The
 * ones already there are used as they are, so a change in the cut only makes what is new. `only`:
 * the frames of the video that are going to be drawn (the check looks at a few).
 */
export async function cutOutForPanel(
  deps: BehindDeps,
  input: {
    props: CameraVideoProps;
    folder: string;
    recordings: readonly { file: string; width: number; height: number }[];
    only?: readonly number[] | undefined;
  },
): Promise<CameraVideoProps> {
  const { props, folder, recordings, only } = input;
  const { panel } = props;
  if (!panel) return props;
  const started = Date.now();
  const wanted = only && new Set(only);
  try {
    // By recording, its frames under the panel that have no mask yet.
    const missing = new Map<number, number[]>();
    for (const piece of props.pieces) {
      for (let i = 0; i < piece.frames; i++) {
        const at = piece.from + i;
        if (wanted && !wanted.has(at)) continue;
        if (!panel.runs.some((r) => at >= r.from && at < r.from + r.frames)) continue;
        const asset = props.people[piece.person]?.asset ?? "";
        const mask = `${folder}/${CUTOUT_FOLDER}/${panelMask(asset, piece.source + i)}`;
        if (await deps.exists(mask)) continue;
        missing.set(piece.person, [...(missing.get(piece.person) ?? []), piece.source + i]);
      }
    }
    const count = [...missing.values()].reduce((sum, frames) => sum + frames.length, 0);
    const ready = { ...props, panel: { ...panel, masks: CUTOUT_FOLDER } };
    if (count === 0) return ready;
    return await deps.withCutOut(async (cutOut) => {
      if (!cutOut) return props;
      for (const [index, frames] of missing) {
        const recording = recordings[index];
        const person = props.people[index];
        const asset = person?.asset;
        if (!recording || !asset) return props;
        const size = matteSize(recording);
        const dir = `${folder}/${CUTOUT_FOLDER}/${asset}`;
        for (const run of runsOf(frames)) {
          const mattes = await mattesOf(deps, cutOut, {
            file: recording.file,
            size,
            run,
            kept: dir,
          });
          for (const [f, matte] of mattes.entries()) {
            await deps.write(
              `${folder}/${CUTOUT_FOLDER}/${panelMask(asset, run.source + f)}`,
              maskPng(cleanHead(matte, faceIn(person, run.source + f))),
            );
          }
        }
      }
      deps.log.info("person cut out for the panel", { frames: count, ms: Date.now() - started });
      return ready;
    });
  } catch (error) {
    deps.log.warn("person not cut out: the head goes under the panel", {
      error: error instanceof Error ? error.message : error,
    });
    return props;
  }
}

/**
 * The person cut out of some frames that follow each other. It is what takes longest (over half a
 * second a frame), so each one is kept in `kept` as the model gave it, and only what is not there is
 * made: neither a second export nor the panel over the same words cuts it out again.
 */
async function mattesOf(
  deps: Pick<BehindDeps, "exists" | "read" | "write" | "makeDir" | "ffmpeg" | "absolute">,
  cutOut: CutOut,
  {
    file,
    size,
    run,
    kept,
  }: {
    file: string;
    size: { width: number; height: number };
    run: { source: number; frames: number };
    kept: string;
  },
): Promise<Matte[]> {
  const path = (source: number) => `${kept}/${source}.matte`;
  const sources = Array.from({ length: run.frames }, (_, f) => run.source + f);
  const mattes = new Map<number, Matte>();
  for (const source of sources) {
    if (!(await deps.exists(path(source)))) continue;
    const matte = unpackMatte(await deps.read(path(source)), size);
    if (matte) mattes.set(source, matte);
  }
  const missing = runsOf(sources.filter((source) => !mattes.has(source)));
  if (missing.length > 0) await deps.makeDir(kept);
  const raw = `${kept}/frames.raw`;
  for (const part of missing) {
    await deps.ffmpeg(framesArgs(deps.absolute(file), part, size, deps.absolute(raw)));
    const found = await cutOut({ data: await deps.read(raw), ...size });
    for (let f = 0; f < part.frames; f++) {
      // The recording can end a frame early: its last one stays.
      const matte = found[f] ?? found.at(-1);
      if (!matte) throw new Error("No frames of the recording.");
      mattes.set(part.source + f, matte);
      await deps.write(path(part.source + f), deflateSync(matte.alpha, { level: 3 }));
    }
  }
  if (missing.length > 0) await deps.write(raw, new Uint8Array());
  return sources.flatMap((source) => mattes.get(source) ?? []);
}

/** A kept matte; null if it is not whole (a worker stopped while writing it). */
function unpackMatte(bytes: Uint8Array, size: { width: number; height: number }): Matte | null {
  try {
    const alpha = new Uint8Array(inflateSync(bytes));
    return alpha.length === size.width * size.height ? { ...size, alpha } : null;
  } catch {
    return null;
  }
}

/** The face in a frame of its recording. */
const faceIn = (person: CameraVideoProps["people"][number], source: number) =>
  (person.track && faceOnTrack(person.track, source / EDIT_FPS)) ?? person.face;

/** Frames that follow each other, in batches. */
function runsOf(frames: readonly number[]): { source: number; frames: number }[] {
  const runs: { source: number; frames: number }[] = [];
  for (const frame of [...new Set(frames)].sort((a, b) => a - b)) {
    const last = runs.at(-1);
    if (last && last.source + last.frames === frame && last.frames < CUTOUT_BATCH) last.frames++;
    else runs.push({ source: frame, frames: 1 });
  }
  return runs;
}

/**
 * ffmpeg: some frames of the recording, small and raw. Half a frame early, so none is skipped; and
 * `passthrough`, or ffmpeg fills that half with the first frame twice and every mask is one late.
 */
export function framesArgs(
  input: string,
  run: { source: number; frames: number },
  size: { width: number; height: number },
  output: string,
): string[] {
  return [
    ...["-v", "error", "-y"],
    ...["-ss", Math.max(0, (run.source - 0.5) / EDIT_FPS).toFixed(4), "-i", input, "-an"],
    ...["-frames:v", String(run.frames), "-fps_mode", "passthrough"],
    ...["-vf", `scale=${size.width}:${size.height}:flags=area`],
    ...["-f", "rawvideo", "-pix_fmt", "rgb24", output],
  ];
}

/** A PNG that is only transparency: the person opaque, the rest not there. */
export function maskPng({ width, height, alpha }: Matte): Uint8Array {
  const rows = Buffer.alloc((width * 2 + 1) * height);
  for (let y = 0; y < height; y++) {
    const row = y * (width * 2 + 1) + 1;
    for (let x = 0; x < width; x++) {
      rows[row + x * 2] = 255;
      rows[row + x * 2 + 1] = alpha[y * width + x] ?? 0;
    }
  }
  const chunk = (type: string, data: Buffer) => {
    const body = Buffer.concat([Buffer.from(type, "latin1"), data]);
    const [length, sum] = [Buffer.alloc(4), Buffer.alloc(4)];
    length.writeUInt32BE(data.length);
    sum.writeUInt32BE(crc32(body));
    return Buffer.concat([length, body, sum]);
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  // 8 bits, gray with transparency.
  header.set([8, 4, 0, 0, 0], 8);
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", header),
    chunk("IDAT", deflateSync(rows, { level: 6 })),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}
