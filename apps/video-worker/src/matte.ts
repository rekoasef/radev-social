import { existsSync } from "node:fs";
import { availableParallelism } from "node:os";
import { join } from "node:path";
import type { Matte } from "@radev/video";
import type { Logger } from "./logger";

// Cutting the person out of a frame (ADR 0037, C7) with MODNet: free, on the CPU, about a second per
// frame on the server. The model is in the image (Dockerfile); without it the big words go in front.

const MODEL_FILE = "modnet.onnx";

/** RGB frames, one after the other, all of the same size. */
export type RawFrames = { data: Uint8Array; width: number; height: number };
export type CutOut = (frames: RawFrames) => Promise<Matte[]>;

/** Loads the model, does the work with it and frees its memory; null without a model. */
export async function withCutOut<T>(
  work: (cutOut: CutOut | null) => Promise<T>,
  log: Logger,
): Promise<T> {
  const file = join(process.env.MATTE_MODEL_DIR ?? "/opt/matte-models", MODEL_FILE);
  if (!existsSync(file)) {
    log.warn("no model to cut the person out", { file });
    return work(null);
  }
  const { InferenceSession, Tensor } = await import("onnxruntime-node");
  const session = await InferenceSession.create(file, {
    intraOpNumThreads: Math.min(4, availableParallelism()),
  });
  try {
    return await work(async ({ data, width, height }) => {
      const points = width * height;
      const mattes: Matte[] = [];
      for (let at = 0; at + points * 3 <= data.length; at += points * 3) {
        // The three colors one after the other, from -1 to 1.
        const input = new Float32Array(points * 3);
        for (let i = 0; i < points; i++) {
          for (let c = 0; c < 3; c++) {
            input[c * points + i] = (data[at + i * 3 + c] ?? 0) / 127.5 - 1;
          }
        }
        const { output } = await session.run({
          input: new Tensor("float32", input, [1, 3, height, width]),
        });
        if (!output) throw new Error("The model gave nothing back.");
        const alpha = Uint8Array.from(output.data as Float32Array, (v) =>
          Math.round(Math.min(1, Math.max(0, v)) * 255),
        );
        mattes.push({ width, height, alpha });
      }
      return mattes;
    });
  } finally {
    await session.release();
  }
}
