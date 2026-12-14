// C0 of the on-camera videos (ADR 0037): puts the plan together. ffmpeg cuts the person and the
// filler, the sound is mixed here and Remotion draws the picture.
//
//   pnpm build <grabación> <carpeta> <carpeta de tomas de apoyo> <salida.mp4> [--stills 1,9.5 | --sound]
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { bundle } from "@remotion/bundler";
import { renderMedia, renderStill, selectComposition } from "@remotion/renderer";
import type { Logo } from "./src/Graphics";
import { ffmpeg, fillerClips } from "./src/media";
import {
  catalogSchema,
  graphicsSchema,
  manualSchema,
  planSchema,
  readHeard,
  span,
} from "./src/plan";
import {
  add,
  blank,
  ending,
  hit,
  music,
  pop,
  riser,
  scratch,
  tick,
  whoosh,
  writeWav,
} from "./src/sound";
import type { CameraProps, Caption, Cover } from "./src/Video";

const argv = process.argv.slice(2);
const at = argv.indexOf("--stills");
const soundAt = argv.indexOf("--sound");
const soundOnly = soundAt !== -1;
if (soundOnly) argv.splice(soundAt, 1);
const stills = at === -1 ? null : (argv.splice(at, 2)[1]?.split(",").map(Number) ?? null);
const [take, folder, fillerDir, output] = argv.map((p) => resolve(p));
if (!take || !folder || !fillerDir || !output) {
  throw new Error("Uso: pnpm build <grabación> <carpeta> <carpeta de apoyo> <salida.mp4>");
}
const FPS = 30;
const heard = readHeard(folder);
const load = (name: string) => JSON.parse(readFileSync(`${folder}/${name}`, "utf8"));
const catalog = catalogSchema.parse(load("catalog.json"));
const plan = planSchema.parse(load("plan.json"));
const graphics = graphicsSchema.parse(load("graphics.json"));
const manual = manualSchema.parse(load("manual.json"));
const logo = existsSync(`${folder}/logo.json`) ? (load("logo.json") as Logo) : null;
const clips = new Map(fillerClips(fillerDir).map((c) => [c.id, c]));
const work = `${folder}/public`;
rmSync(work, { recursive: true, force: true });
mkdirSync(work, { recursive: true });

// --- The talk, piece by piece (whole frames, so the picture and the voice never drift apart).
let total = 0;
const pieces = plan.pieces.map((piece) => {
  const { start, end: said } = span(heard, piece);
  // The last one holds for a moment (the music goes out there, not over the last word).
  const after = heard.sounds.find((s) => s.start > said)?.start ?? heard.seconds;
  const end = piece === plan.pieces.at(-1) ? Math.min(said + 0.4, after - 0.05) : said;
  const frames = Math.round((end - start) * FPS);
  const placed = { ...piece, start, frames, from: total };
  total += frames;
  return placed;
});
const list = pieces.map((p, i) => {
  const file = `${work}/p${i}.mkv`;
  const seconds = p.frames / FPS;
  ffmpeg([
    ...["-ss", p.start.toFixed(3), "-i", take],
    ...["-vf", `fps=${FPS},scale=1080:1920:flags=lanczos,unsharp=5:5:0.5,setsar=1`],
    ...["-af", `aresample=48000,afade=t=in:d=0.015,afade=t=out:st=${seconds - 0.04}:d=0.04`],
    ...["-frames:v", String(p.frames), "-t", seconds.toFixed(4), "-pix_fmt", "yuv420p"],
    ...["-c:v", "libx264", "-preset", "fast", "-crf", "14", "-c:a", "pcm_s16le", file],
  ]);
  return `file '${file}'`;
});
writeFileSync(`${work}/list.txt`, list.join("\n"));
const join = ["-f", "concat", "-safe", "0", "-i", `${work}/list.txt`];
ffmpeg([...join, "-an", "-c:v", "libx264", "-crf", "14", "-g", "15", `${work}/person.mp4`]);
ffmpeg([...join, "-vn", "-c:a", "pcm_s16le", `${work}/talk.wav`]);

/** The frame of the video where a word starts or ends. */
function frameOf(id: number, edge: "start" | "end"): number {
  const piece = pieces.find((p) => id >= p.first && id <= p.last);
  const word = heard.words.find((w) => w.id === id);
  if (!piece || !word) throw new Error(`word ${id} is not in the video`);
  const frame = piece.from + Math.round((word[edge] - piece.start) * FPS);
  return Math.max(piece.from, Math.min(piece.from + piece.frames, frame));
}

// --- The filler: up to the next one if it comes right after (going back to the person for less than
// a second reads as a mistake); never shorter than 0.8 s.
const CHAIN = FPS;
const placed = plan.covers.map((cover) => ({
  cover,
  from: frameOf(cover.first, "start"),
  to: frameOf(cover.last, "end"),
}));
const covers: (Cover & { clip: string; clipFrom: number })[] = placed.map((p, i) => {
  const next = placed[i + 1];
  const to = next && next.from - p.to < CHAIN ? next.from : p.to + 4;
  const frames = Math.min(Math.max(to - p.from, 0.8 * FPS), (next?.from ?? total) - p.from);
  const moment = catalog.moments[p.cover.moment];
  const clip = clips.get(moment?.clip ?? "");
  if (!moment || !clip) throw new Error("filler not found");
  const clipFrom = Math.max(0, Math.min(p.cover.from, clip.seconds - frames / FPS - 0.1));
  const src = `c${i}.mp4`;
  const size = clip.wide ? "-2:1920" : "1080:1920:force_original_aspect_ratio=increase";
  ffmpeg([
    ...["-ss", clipFrom.toFixed(2), "-i", clip.file, "-an", "-frames:v", String(frames)],
    ...["-vf", `fps=${FPS},scale=${size}:flags=lanczos,setsar=1`, "-pix_fmt", "yuv420p"],
    ...["-c:v", "libx264", "-crf", "15", "-g", "15", `${work}/${src}`],
  ]);
  const previous = placed[i - 1];
  const chained = previous !== undefined && p.from - previous.to < CHAIN;
  const same = p.cover.link === "same" && chained && /logo/i.test(moment.shows);
  return {
    src,
    from: p.from,
    frames,
    wide: clip.wide,
    focus: moment.focus,
    enter: same ? "flash" : chained ? "zoom" : "whip",
    mark:
      graphics.mark && graphics.mark.at >= p.cover.first && graphics.mark.at <= p.cover.last
        ? { at: manual.track[0]?.frame ?? 0, track: manual.track }
        : null,
    clip: clip.id,
    clipFrom,
  };
});

// --- The camera: closer or farther on every cut, and it moves in on the strong words.
const FAR = 1.35;
const NEAR = 1.75;
const hidden = (frame: number) => covers.some((c) => frame >= c.from && frame < c.from + c.frames);
const shots: CameraProps["shots"] = [];
pieces.forEach((p, i) => {
  shots.push({ at: p.from, zoom: i % 2 ? NEAR : FAR, soft: false });
  const strong = plan.strong
    .filter((id) => id >= p.first && id <= p.last)
    .map((id) => frameOf(id, "start"))
    .filter((f) => f - p.from > 0.7 * FPS && !hidden(f));
  for (const f of strong) {
    const zoom = (shots.at(-1)?.zoom ?? FAR) + 0.22;
    shots.push({ at: f, zoom: Math.min(zoom, 2), soft: true });
  }
});

// --- The captions: up to three words, cut at the punctuation; the strong word on its own.
const spelled = new Map(plan.spelling.map((s) => [s.id, s.word]));
const captions: Caption[][] = [];
for (const p of pieces) {
  const words = heard.words.filter((w) => w.id >= p.first && w.id <= p.last);
  let group: Caption[] = [];
  const close = () => {
    if (group.length > 0) captions.push(group);
    group = [];
  };
  words.forEach((w, i) => {
    const raw = spelled.get(w.id) ?? w.word;
    const strong = plan.strong.includes(w.id);
    const text = raw.replace(/[.,;:…"]/g, "");
    const next = words[i + 1];
    const from = i === 0 ? p.from : frameOf(w.id, "start");
    const to = next ? frameOf(next.id, "start") : p.from + p.frames;
    if (group.reduce((n, x) => n + x.text.length, text.length) > 17) close();
    group.push({ text, from, to, strong });
    if (strong || group.length === 3 || /[.,;:?!]$/.test(raw)) close();
  });
  close();
}

// --- The graphics, over the words the AI chose.
const CLOSING = Math.round(2.7 * FPS);
const talk = total;
const frames = talk + CLOSING;
const pieceEnd = (id: number) => {
  const piece = pieces.find((p) => id >= p.first && id <= p.last);
  return piece ? piece.from + piece.frames : total;
};
const cards = graphics.compare ? [graphics.compare.a, graphics.compare.b] : [];
const images = cards.map((_, i) => {
  const still = manual.stills[i];
  if (!still) return null;
  const crop = `crop=iw*${still.w}:ih*${still.h}:iw*${still.x - still.w / 2}:ih*${still.y - still.h / 2}`;
  const look = `${crop},scale=840:-2:flags=lanczos,unsharp=5:5:0.8,eq=contrast=1.08:saturation=1.1`;
  ffmpeg([
    "-ss",
    String(still.second),
    "-i",
    take,
    "-frames:v",
    "1",
    "-vf",
    look,
    `${work}/s${i}.png`,
  ]);
  return `s${i}.png`;
});
const compare: CameraProps["compare"] = graphics.compare
  ? {
      from: frameOf(graphics.compare.a.at, "start"),
      to: pieceEnd(graphics.compare.versus ?? graphics.compare.b.at) + 4,
      cards: cards.map((c, i) => ({
        text: c.text,
        at: frameOf(c.at, "start"),
        image: images[i] ?? null,
      })),
      versusAt: graphics.compare.versus ? frameOf(graphics.compare.versus, "start") : null,
    }
  : null;
const items =
  graphics.steps?.items.map((s) => ({ text: s.text, at: frameOf(s.at, "start") })) ?? [];
const lastCover = covers.at(-1);
const steps: CameraProps["steps"] =
  items.length > 0
    ? {
        from: items[0]?.at ?? 0,
        // It leaves with the last filler clip, or a second after the last tick.
        to: Math.max(
          (items.at(-1)?.at ?? 0) + FPS,
          lastCover ? lastCover.from + lastCover.frames + 6 : 0,
        ),
        items,
      }
    : null;
const props: CameraProps = {
  frames,
  person: "person.mp4",
  face: plan.face,
  shots,
  covers,
  captions,
  hook: { text: plan.hook, frames: Math.round(2.4 * FPS) },
  signs: plan.signs.map((s) => ({
    text: s.text,
    from: frameOf(s.at, "start"),
    // A sign makes room for the steps.
    frames: Math.min(
      Math.round(2.3 * FPS),
      Math.max(FPS, (steps?.from ?? frames) - frameOf(s.at, "start") + 4),
    ),
  })),
  steps,
  compare,
  closing: { from: talk, frames: CLOSING, text: graphics.closing, logo },
  accent: process.env.ACCENT ?? "#e8432a",
};

// --- The sound: voice, music that makes room for it, effects and the clips' own sound.
const seconds = frames / FPS;
const { beatAt, silence } = plan.music;
const quiet = silence
  ? {
      from: frameOf(silence.first, "start") / FPS,
      // The rhythm comes back with the next piece.
      to: (pieces.find((p) => p.from >= frameOf(silence.last, "end"))?.from ?? frames) / FPS,
    }
  : null;
const beat = frameOf(beatAt, "start") / FPS;
// The star of the closing lands here, and the rhythm with it.
const landing = (talk + 7) / FPS;
writeWav(
  `${work}/music.wav`,
  music({ seconds, beatAt: beat, silence: quiet, stopAt: landing }),
  0.8,
);

const effects = blank(seconds + 1);
add(effects, hit, 0, 0.5);
add(effects, hit, beat, 0.4);
if (quiet) {
  // Short and low: it must not cover the question.
  const length = Math.min(0.55, quiet.to - quiet.from);
  add(effects, riser(length), quiet.to - length, 0.07);
  add(effects, hit, quiet.to, 0.5);
}
for (const [i, c] of covers.entries()) {
  const when = c.from / FPS;
  add(effects, whoosh(), when - 0.2, c.enter === "whip" ? 0.42 : 0.2, i % 2 ? 0.4 : -0.4);
  if (c.enter === "flash") add(effects, hit, when, 0.45);
}
const last = covers.at(-1);
if (last) add(effects, whoosh(), (last.from + last.frames) / FPS - 0.2, 0.32);
for (const s of props.signs) add(effects, whoosh(0.3), s.from / FPS - 0.1, 0.26, -0.5);
for (const g of captions.flat()) if (g.strong) add(effects, pop, g.from / FPS, 0.2);
for (const item of items) add(effects, tick, item.at / FPS + 0.2, 0.34, -0.3);
if (compare) {
  compare.cards.forEach((c, i) => {
    add(effects, whoosh(0.34), c.at / FPS - 0.08, 0.34, i ? 0.6 : -0.6);
  });
  if (compare.versusAt !== null) add(effects, hit, compare.versusAt / FPS, 0.4);
}
for (const c of covers) if (c.mark) add(effects, scratch(0.42), (c.from + c.mark.at) / FPS, 0.3);
add(effects, whoosh(0.55), (talk - 12) / FPS, 0.5);
add(effects, hit, landing, 0.75);
add(effects, ending(seconds - landing), landing, 0.34);
writeWav(`${work}/effects.wav`, effects);

const own = covers.filter((c) => clips.get(c.clip)?.sound);
ffmpeg([
  ...["-i", `${work}/talk.wav`, "-i", `${work}/music.wav`, "-i", `${work}/effects.wav`],
  ...own.flatMap((c) => [
    ...["-ss", c.clipFrom.toFixed(2), "-t", (c.frames / FPS).toFixed(3)],
    ...["-i", clips.get(c.clip)?.file ?? ""],
  ]),
  "-filter_complex",
  [
    // Voice: no rumble, less of the room's "box", more presence, even, and no hard esses.
    `[0:a]highpass=f=85,equalizer=f=280:t=q:w=1.1:g=-3,equalizer=f=3400:t=q:w=1:g=3.5,treble=g=2:f=9000,acompressor=threshold=-22dB:ratio=3.2:attack=8:release=140:makeup=2,deesser=i=0.25,loudnorm=I=-15:TP=-2:LRA=7,aresample=48000,apad=whole_dur=${seconds.toFixed(3)},aformat=channel_layouts=stereo,asplit=2[voice][key]`,
    "[1:a]lowpass=f=11000,volume=0.5[m]",
    "[m][key]sidechaincompress=threshold=0.03:ratio=5:attack=15:release=320[music]",
    "[2:a]volume=0.7[fx]",
    ...own.map((c, i) => {
      const s = c.frames / FPS;
      const when = Math.round((c.from / FPS) * 1000);
      return `[${i + 3}:a]aresample=48000,aformat=channel_layouts=stereo,highpass=f=120,alimiter=limit=0.5,volume=0.35,afade=t=in:d=0.08,afade=t=out:st=${Math.max(0, s - 0.12).toFixed(3)}:d=0.12,adelay=${when}:all=1[o${i}]`;
    }),
    `[voice][music][fx]${own.map((_, i) => `[o${i}]`).join("")}amix=inputs=${3 + own.length}:normalize=0,alimiter=limit=0.89,afade=t=out:st=${(seconds - 0.5).toFixed(3)}:d=0.5[mix]`,
  ].join(";"),
  ...["-map", "[mix]", "-t", seconds.toFixed(4), "-c:a", "pcm_s16le", "-ar", "48000"],
  `${folder}/mix.wav`,
]);
writeFileSync(`${folder}/props.json`, JSON.stringify(props, null, 1));

if (soundOnly) process.exit(0);

// --- The picture.
const here = dirname(fileURLToPath(import.meta.url));
const serveUrl = await bundle({ entryPoint: `${here}/src/entry.tsx`, publicDir: work });
try {
  const browserExecutable = process.env.CHROME ?? null;
  const base = { serveUrl, inputProps: props, browserExecutable };
  const composition = await selectComposition({ ...base, id: "camera" });
  if (stills) {
    for (const s of stills) {
      const frame = Math.min(frames - 1, Math.round(s * FPS));
      const file = `${folder}/still-${s}.jpeg`;
      await renderStill({
        ...base,
        composition,
        frame,
        output: file,
        imageFormat: "jpeg",
        scale: 0.4,
      });
    }
  } else {
    const silent = `${folder}/silent.mp4`;
    const started = Date.now();
    await renderMedia({
      ...base,
      composition,
      codec: "h264",
      crf: 18,
      concurrency: 4,
      muted: true,
      outputLocation: silent,
    });
    ffmpeg([
      ...["-i", silent, "-i", `${folder}/mix.wav`, "-map", "0:v", "-map", "1:a", "-c:v", "copy"],
      ...["-c:a", "aac", "-b:a", "192k", "-movflags", "+faststart", "-shortest", output],
    ]);
    console.log(
      `${output}: ${seconds.toFixed(1)} s, render ${((Date.now() - started) / 1000).toFixed(0)} s`,
    );
  }
} finally {
  rmSync(serveUrl, { recursive: true, force: true });
}
