// La voz del operador (ADR 0033): sube una grabación leyendo el guion, Whisper dice qué palabra se
// oye en cada momento y acá se emparejan esas palabras con las del guion. Sin I/O.
import { z } from "zod";
import { normWord } from "./text";

/** Lo que sube la web y lo que deja el worker, relativos a la carpeta del video. */
export const RECORDING_UPLOAD_PATH = "own/upload.json";
export const RECORDING_RESULT_PATH = "own/recording.json";
export const RECORDING_EXTENSIONS = ["m4a", "mp3", "wav", "ogg", "opus", "webm", "aac"] as const;
export const RECORDING_MAX_BYTES = 40 * 1024 * 1024;
/** Por debajo de esto, el audio no es una lectura de este guion. */
export const RECORDING_MIN_MATCH = 0.6;

const heardSchema = z.object({ word: z.string(), start: z.number(), end: z.number() });
export type HeardWord = z.infer<typeof heardSchema>;

/**
 * Dónde van la grabación y lo que escuchó Whisper. Un corto es una sola parte (los caminos de
 * siempre); un largo, una por capítulo (`part` 1, 2…: `own/c1/…`, ADR 0034).
 */
export function recordingPaths(part?: number): { upload: string; result: string; dir: string } {
  if (part === undefined) {
    return { upload: RECORDING_UPLOAD_PATH, result: RECORDING_RESULT_PATH, dir: "own" };
  }
  return {
    upload: `own/c${part}/upload.json`,
    result: `own/c${part}/recording.json`,
    dir: `own/c${part}`,
  };
}

export const recordingUploadSchema = z.object({
  /** El audio subido (`own/take-<momento>.m4a`; en un largo, `own/c2/take-<momento>.m4a`). */
  file: z.string().regex(/^own\/(c\d\/)?take-\d+\.[a-z0-9]+$/),
});

/** Lo que escuchó Whisper en un audio, o por qué no se pudo. */
export const recordingResultSchema = z.object({
  file: z.string(),
  heard: z.array(heardSchema),
  error: z.string().optional(),
});
export type RecordingResult = z.infer<typeof recordingResultSchema>;

export type Alignment = {
  /** Las palabras del guion, en orden, con el momento en que se dicen. */
  words: HeardWord[];
  /** Qué parte de las palabras del guion se reconoció en el audio (0 a 1). */
  match: number;
  /** Escenas (1 = la primera) de las que no se reconoció ninguna palabra. */
  silentScenes: number[];
};

/** Las parejas de la subsecuencia común más larga: índice en `a` → índice en `b`. */
function commonWords(a: readonly string[], b: readonly string[]): Map<number, number> {
  const width = b.length + 1;
  const length = new Uint16Array((a.length + 1) * width);
  const at = (i: number, j: number) => length[i * width + j] ?? 0;
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) {
      length[i * width + j] =
        a[i] && a[i] === b[j] ? at(i + 1, j + 1) + 1 : Math.max(at(i + 1, j), at(i, j + 1));
    }
  }
  const pairs = new Map<number, number>();
  for (let i = 0, j = 0; i < a.length && j < b.length; ) {
    if (a[i] && a[i] === b[j] && at(i, j) === at(i + 1, j + 1) + 1) pairs.set(i++, j++);
    else if (at(i + 1, j) >= at(i, j + 1)) i++;
    else j++;
  }
  return pairs;
}

const round3 = (x: number) => Math.round(x * 1000) / 1000;

/**
 * Pone tiempos a las palabras del guion (`texts`: la narración de cada escena). Las reconocidas
 * toman el momento del audio; las que no (un número dicho de otra forma, un tropiezo) se reparten en
 * el hueco entre sus vecinas, según su largo.
 */
export function alignRecording(texts: readonly string[], heard: readonly HeardWord[]): Alignment {
  const scenes = texts.map((t) => t.split(/\s+/).filter(Boolean));
  const script = scenes.flat();
  const pairs = commonWords(
    script.map(normWord),
    heard.map((h) => normWord(h.word)),
  );

  const times: ({ start: number; end: number } | undefined)[] = script.map((_, i) => {
    const j = pairs.get(i);
    const h = j === undefined ? undefined : heard[j];
    return h ? { start: h.start, end: Math.max(h.start, h.end) } : undefined;
  });
  const last = heard.at(-1)?.end ?? 0;
  for (let i = 0; i < script.length; ) {
    if (times[i]) {
      i++;
      continue;
    }
    let next = i;
    while (next < script.length && !times[next]) next++;
    const from = times[i - 1]?.end ?? heard[0]?.start ?? 0;
    const to = Math.max(from, times[next]?.start ?? last);
    const sizes = script.slice(i, next).map((w) => w.length);
    const total = sizes.reduce((a, b) => a + b, 0) || 1;
    let t = from;
    for (const [k, size] of sizes.entries()) {
      const end = t + ((to - from) * size) / total;
      times[i + k] = { start: t, end };
      t = end;
    }
    i = next;
  }

  let at = 0;
  const silentScenes = scenes.flatMap((words, scene) => {
    const first = at;
    at += words.length;
    const found = words.some((_, k) => pairs.has(first + k));
    return found ? [] : [scene + 1];
  });
  return {
    words: script.map((word, i) => ({
      word,
      start: round3(times[i]?.start ?? 0),
      end: round3(times[i]?.end ?? 0),
    })),
    match: script.length ? pairs.size / script.length : 0,
    silentScenes,
  };
}

/** Por qué una grabación no sirve para este guion, o null si sirve. */
export function recordingProblem(alignment: Alignment): string | null {
  if (alignment.match < RECORDING_MIN_MATCH) {
    return `Solo reconocí el ${Math.round(alignment.match * 100)} % del guion en el audio. ¿Es la grabación de este video y se escucha bien?`;
  }
  if (alignment.silentScenes.length) {
    return `No encontré en el audio las escenas ${alignment.silentScenes.join(", ")}. ¿Las salteaste?`;
  }
  return null;
}
