// P1 of ADR 0054: puts together what the sample needs (cut-out, sounds, times) and renders it.
//   data | masks <n> <of>   (then render.mjs)
// From apps/video-worker, with the env of the repo and MATTE_MODEL_DIR (see README.md).
import { execFileSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { framesArgs, maskPng } from "../../apps/video-worker/src/edits/behind";
import { withCutOut } from "../../apps/video-worker/src/matte";
import * as db from "../../packages/db/src";
import * as v from "../../packages/video/src";
import type { PanelProps, Piece } from "./src/Panel";

const EDIT = "d22aaefe-59ee-4f30-8dea-eb32af8feac3";
const here = dirname(fileURLToPath(import.meta.url));
const pub = join(here, "out/public");
const props = join(here, "out/props.json");
const person = join(pub, "person.mp4");
mkdirSync(join(pub, "masks"), { recursive: true });
const [what, a, b] = process.argv.slice(2);

/** First and last word, and seconds of air before and after. */
const PARTS = [
  { first: 0, last: 3, before: 0.08, after: 0.17, panel: false },
  { first: 4, last: 9, before: 0.08, after: 0.1, panel: true },
  { first: 68, last: 72, before: 0.04, after: 0.08, panel: true },
  { first: 83, last: 85, before: 0.04, after: 0.08, panel: true },
  { first: 94, last: 96, before: 0.04, after: 0.4, panel: true },
];

async function data() {
  const made = db.createDb(process.env.DATABASE_URL ?? "");
  const conn = (made as { db?: db.Database }).db ?? (made as unknown as db.Database);
  const assets = await db.listEditAssets(conn, EDIT);
  const recording = assets.find((x) => x.recording);
  const doc = await db.getCurrentEditDocument(conn, EDIT, "transcript");
  const words = v.editTranscriptDocSchema.parse(doc?.data).phrases.flatMap((p) => p.words);
  if (!recording?.preparedFile) throw new Error("no recording");
  copyFileSync(join(process.env.MEDIA_DIR ?? "", recording.preparedFile), person);

  const pieces: Piece[] = [];
  const said: Record<string, number> = {};
  let from = 0;
  for (const part of PARTS) {
    const own = words.filter((w) => w.id >= part.first && w.id <= part.last);
    const source = Math.round(((own[0]?.start ?? 0) - part.before) * 30);
    const frames = Math.round(((own.at(-1)?.end ?? 0) + part.after) * 30) - source;
    for (const w of own) {
      const key = w.word.toLowerCase().replace(/[^\p{L}]/gu, "");
      said[key] ??= Math.max(from, from + Math.round(w.start * 30) - source);
    }
    pieces.push({ from, frames, source, panel: part.panel });
    from += frames;
  }

  // The head stays under the panel's edge, wherever the person moves; softly, over a second.
  const faces = (recording.faces ?? []) as { at: number; x: number; y: number; h: number }[];
  const zoom = 1.1;
  const place = pieces.flatMap((p) =>
    Array.from({ length: p.frames }, (_, i) => {
      const at = (p.source + i) / 30;
      const inside = (f: { at: number }) =>
        f.at >= p.source / 30 - 0.2 && f.at <= (p.source + p.frames) / 30 + 0.2;
      const near = faces.filter((f) => inside(f) && Math.abs(f.at - at) <= 0.8);
      const middle = (n: number[]) => {
        const s = [...n].sort((x, y) => x - y);
        const cut = s.slice(Math.floor(s.length / 4), Math.max(1, Math.ceil(s.length * 0.75)));
        return cut.reduce((sum, x) => sum + x, 0) / Math.max(1, cut.length);
      };
      const x = middle(near.map((f) => f.x));
      const top = middle(near.map((f) => f.y - 0.85 * f.h));
      const hold = (n: number, least: number, most: number) => Math.min(most, Math.max(least, n));
      return {
        zoom,
        x: hold(540 - x * 1080 * zoom, 1080 - 1080 * zoom, 0),
        y: p.panel
          ? hold(500 - top * 1920 * zoom, 1920 - 1920 * zoom, 420)
          : hold(-60, 1920 - 1920 * zoom, 0),
      };
    }),
  );
  // What is left of the steps between one face and the next.
  const soft = place.map((q, i) => {
    const p = pieces.find((x) => i >= x.from && i < x.from + x.frames);
    if (!p) return q;
    const near = place.slice(Math.max(p.from, i - 9), Math.min(p.from + p.frames, i + 10));
    const mean = (k: "x" | "y") => near.reduce((s, n) => s + n[k], 0) / near.length;
    return { zoom, x: Math.round(mean("x") * 10) / 10, y: Math.round(mean("y") * 10) / 10 };
  });
  writeFileSync(props, JSON.stringify({ pieces, said, place: soft, frames: from } as PanelProps));

  const at = (frame = 0) => frame / 30;
  const panel = pieces[1]?.from ?? 0;
  const cue = (kind: "pop" | "boom" | "punch" | "shine", frame = 0, gain = 0.7, pan = 0) =>
    ({ kind, at: at(frame), gain, pan }) as const;
  const whoosh = (frame: number, seconds = 0.4) =>
    ({ kind: "whoosh", at: at(frame), gain: 0.6, pan: 0, seconds }) as const;
  const cues: v.SoundCue[] = [
    cue("boom", said.probar, 0.8),
    whoosh(panel - 3),
    cue("pop", said.editor),
    cue("pop", said.subtítulos, 0.8, -0.4),
    cue("pop", said.filtros, 0.8),
    cue("pop", said.luminosidad, 0.8, 0.4),
    cue("shine", said.luminosidad, 0.7, 0.2),
  ];
  writeFileSync(join(pub, "effects.wav"), v.wavBytes(v.makeEffects(cues, from / 30, "digital")));
  copyFileSync(
    join(process.env.MEDIA_DIR ?? "", `edits/${EDIT}/music/bed.wav`),
    join(pub, "music.wav"),
  );
  console.log({ frames: from, seconds: from / 30, pieces, said });
}

/** Every frame with the panel, in `of` parts to run side by side; what is done is not done again. */
async function masks(n: number, of: number) {
  const { pieces } = JSON.parse(readFileSync(props, "utf8")) as PanelProps;
  const size = v.matteSize({ width: 1080, height: 1920 });
  const todo = pieces
    .filter((p) => p.panel)
    .flatMap((p) => Array.from({ length: p.frames }, (_, i) => p.source + i))
    .filter((_, i, all) => Math.floor((i * of) / all.length) === n)
    .filter((f) => !existsSync(join(pub, `masks/${f}.png`)));
  const started = Date.now();
  const log = { warn: console.warn } as unknown as Parameters<typeof withCutOut>[1];
  await withCutOut(async (cutOut) => {
    if (!cutOut) throw new Error("no model: MATTE_MODEL_DIR");
    const raw = join(here, `out/raw-${n}`);
    for (let i = 0; i < todo.length; ) {
      let run = 1;
      while (run < 20 && todo[i + run] === (todo[i] ?? 0) + run) run++;
      execFileSync("ffmpeg", framesArgs(person, { source: todo[i] ?? 0, frames: run }, size, raw));
      const found = await cutOut({ data: readFileSync(raw), ...size });
      for (let f = 0; f < run; f++) {
        const matte = found[f] ?? found.at(-1);
        if (matte) writeFileSync(join(pub, `masks/${(todo[i] ?? 0) + f}.png`), maskPng(matte));
      }
      i += run;
    }
  }, log);
  console.log("masks", n, todo.length, `${Date.now() - started} ms`, size);
}

if (what === "data") await data();
else if (what === "masks") await masks(Number(a ?? 0), Number(b ?? 1));
process.exit(0);
