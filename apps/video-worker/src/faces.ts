import { existsSync } from "node:fs";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { availableParallelism, tmpdir } from "node:os";
import { join } from "node:path";
import { type FaceSample, faceRate, usableTrack } from "@radev/video";
import type { Logger } from "./logger";

// Where the face is all along a recording (ADR 0053, D2), with YuNet (MIT, 230 KB): free, on the CPU,
// some 20 ms per look. The model is in the image (Dockerfile); without it the camera looks at the
// point the operator marks, as always.

const MODEL_FILE = "yunet.onnx";
/** The model only takes this size, with blue first. */
const SIDE = 640;
const POINTS = SIDE * SIDE;
/** The sizes of the grids it answers with, in pixels per cell. */
const STRIDES = [8, 16, 32] as const;
const LEAST_SURE = 0.6;
/** Looks read at once: a frame is 1.2 MB. */
const AT_ONCE = 48;

/** A face in pixels of the model's picture. */
type Found = { x: number; y: number; width: number; height: number };
type Outputs = Record<string, { data: unknown } | undefined>;

/** The biggest face the model is sure of: whoever talks is nearer than anybody behind. */
export function biggestFace(outputs: Outputs): Found | null {
  let best: Found | null = null;
  for (const stride of STRIDES) {
    const read = (name: string) => (outputs[`${name}_${stride}`]?.data ?? []) as Float32Array;
    const [sure, object, box] = [read("cls"), read("obj"), read("bbox")];
    const across = SIDE / stride;
    const unit = (n: number | undefined) => Math.min(1, Math.max(0, n ?? 0));
    for (let i = 0; i < across * across; i++) {
      if (Math.sqrt(unit(sure[i]) * unit(object[i])) < LEAST_SURE) continue;
      const height = Math.exp(box[i * 4 + 3] ?? 0) * stride;
      if (best && height <= best.height) continue;
      best = {
        x: ((i % across) + (box[i * 4] ?? 0)) * stride,
        y: (Math.floor(i / across) + (box[i * 4 + 1] ?? 0)) * stride,
        width: Math.exp(box[i * 4 + 2] ?? 0) * stride,
        height,
      };
    }
  }
  return best;
}

/** The face all along a video of a size, or null: no model, or nobody to follow. */
export async function findFaces(
  file: string,
  video: { seconds: number; width: number; height: number },
  ffmpeg: (args: readonly string[]) => Promise<unknown>,
  log: Logger,
): Promise<FaceSample[] | null> {
  const model = join(process.env.MATTE_MODEL_DIR ?? "/opt/matte-models", MODEL_FILE);
  if (!existsSync(model)) {
    log.warn("no model to find the face", { file: model });
    return null;
  }
  const started = Date.now();
  const rate = faceRate(video.seconds);
  const scale = SIDE / Math.max(video.width, video.height);
  const [width, height] = [video.width * scale, video.height * scale];
  const { InferenceSession, Tensor } = await import("onnxruntime-node");
  const session = await InferenceSession.create(model, {
    intraOpNumThreads: Math.min(4, availableParallelism()),
  });
  const dir = await mkdtemp(join(tmpdir(), "faces-"));
  try {
    const raw = join(dir, "frames.raw");
    const samples: FaceSample[] = [];
    let looks = 0;
    for (let from = 0; from < video.seconds; from += AT_ONCE / rate) {
      await ffmpeg([
        ...["-v", "error", "-y", "-ss", from.toFixed(3), "-t", (AT_ONCE / rate).toFixed(3)],
        ...["-i", file, "-an", "-frames:v", String(AT_ONCE), "-vf"],
        `fps=${rate}:round=down,scale=${SIDE}:${SIDE}:force_original_aspect_ratio=decrease,pad=${SIDE}:${SIDE}:0:0`,
        ...["-f", "rawvideo", "-pix_fmt", "bgr24", raw],
      ]);
      const data = await readFile(raw);
      for (let i = 0; (i + 1) * POINTS * 3 <= data.length; i++) {
        const input = new Float32Array(POINTS * 3);
        const start = i * POINTS * 3;
        for (let p = 0; p < POINTS; p++) {
          for (let c = 0; c < 3; c++) input[c * POINTS + p] = data[start + p * 3 + c] ?? 0;
        }
        const face = biggestFace(
          await session.run({ input: new Tensor("float32", input, [1, 3, SIDE, SIDE]) }),
        );
        looks++;
        if (!face) continue;
        const part = (n: number) => Math.round(Math.min(1, Math.max(0, n)) * 1000) / 1000;
        samples.push({
          at: Math.round((from + i / rate) * 1000) / 1000,
          x: part(face.x / width),
          y: part(face.y / height),
          h: Math.max(0.001, part(face.height / height)),
        });
      }
    }
    log.info("face followed", { looks, found: samples.length, ms: Date.now() - started });
    return usableTrack(samples, looks);
  } finally {
    await session.release();
    await rm(dir, { recursive: true, force: true });
  }
}
