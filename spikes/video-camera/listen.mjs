// C0 of the on-camera videos (ADR 0037): what is said in a recording, word by word, and where the
// sound is. It writes a folder with the stretches of speech and a readable transcript.
//
//   node listen.mjs <video o audio> <carpeta de salida> --model <ggml-large-v3-turbo-q5_0.bin>
//
// Needs ffmpeg and the image with Whisper (docker build --target whisper -t radev-whisper:c0 .).
// What the first real recording taught (2026-12-14):
// - Whisper's plain word times are off by 0.6 s; with DTW a word's END is right to ~0.06 s.
// - It skips false starts and noises: a stretch with sound and no words is never kept.
// - It makes words up where nobody speaks, all at the same instant: those are dropped.
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, dirname, resolve } from "node:path";

const argv = process.argv.slice(2);
const at = argv.indexOf("--model");
const model = at === -1 ? null : argv.splice(at, 2)[1];
const [input, folder] = argv;
if (!input || !folder || !model) {
  console.error("Uso: node listen.mjs <video o audio> <carpeta> --model <modelo.bin>");
  process.exit(1);
}
const out = resolve(folder);
mkdirSync(out, { recursive: true });

function run(command, args) {
  const result = spawnSync(command, args, { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  if (result.status !== 0) {
    throw new Error(`${command}: ${result.error?.message ?? result.stderr.slice(-800)}`);
  }
  return result;
}

const wav = `${out}/audio.wav`;
run("ffmpeg", ["-v", "error", "-y", "-i", input, "-ar", "16000", "-ac", "1", wav]);
const seconds = (readFileSync(wav).length - 44) / 32000;

// Silences, measured against the recording's own loudness (a quiet room and a street both work).
const loudness = run("ffmpeg", ["-i", wav, "-af", "volumedetect", "-f", "null", "-"]).stderr;
const mean = Number(/mean_volume: (-?[\d.]+)/.exec(loudness)?.[1] ?? -20);
const threshold = Math.max(-50, mean - 14);
const filter = `silencedetect=noise=${threshold}dB:d=0.25`;
const found = run("ffmpeg", ["-i", wav, "-af", filter, "-f", "null", "-"]).stderr;
const silences = [...found.matchAll(/silence_start: (-?[\d.]+)[\s\S]*?silence_end: ([\d.]+)/g)].map(
  (m) => ({ start: Math.max(0, Number(m[1])), end: Number(m[2]) }),
);

// Stretches of sound; pauses under 0.45 s are part of speaking.
const stretches = [];
let from = 0;
for (const silence of [...silences, { start: seconds, end: seconds }]) {
  if (silence.start - from >= 0.12) {
    const last = stretches.at(-1);
    if (last && from - last.end < 0.45) last.end = silence.start;
    else stretches.push({ start: from, end: silence.start });
  }
  from = silence.end;
}

const started = Date.now();
// Listening takes minutes: it is done once per folder.
if (!existsSync(`${out}/heard.json`))
  run("docker", [
    ...["run", "--rm", "-v", `${out}:/w`, "-v", `${dirname(resolve(model))}:/m:ro`],
    ...["radev-whisper:c0", "/opt/whisper.cpp/build/bin/whisper-cli"],
    ...["-m", `/m/${basename(model)}`, "-l", "es", "-dtw", "large.v3.turbo"],
    ...["-ojf", "-of", "/w/heard", "-f", "/w/audio.wav"],
  ]);
const took = (Date.now() - started) / 1000;

// Tokens to words: a word ends at its last token with letters (the "?" falls in the pause after).
const heard = [];
for (const segment of JSON.parse(readFileSync(`${out}/heard.json`, "utf8")).transcription) {
  for (const token of segment.tokens) {
    if (token.text.startsWith("[_") || !token.text.trim()) continue;
    const t = token.t_dtw / 100;
    const letters = /[\p{L}\p{N}]/u.test(token.text);
    const last = heard.at(-1);
    if (token.text.startsWith(" ") || !last) heard.push({ word: token.text.trim(), end: t });
    else {
      last.word += token.text;
      if (letters) last.end = t;
    }
  }
}
// Made up: three or more words in a row at the same instant. The last one is kept: it is the real
// word the others were stuck to (if nobody spoke there, it has no sound and goes out anyway).
const same = (i) => heard[i + 1] && Math.abs(heard[i].end - heard[i + 1].end) < 0.03;
const madeUp = (_, i) => same(i) && (same(i + 1) || (i > 0 && same(i - 1)));

const dropped = [];
const phrases = stretches.map((s) => ({ ...s, words: [] }));
heard.forEach((w, i) => {
  const home = phrases.find((p) => w.end >= p.start - 0.1 && w.end <= p.end + 0.25);
  if (!home || madeUp(w, i)) dropped.push(w);
  else home.words.push(w);
});
let id = 0;
for (const phrase of phrases) {
  phrase.words = phrase.words.map((w, i) => ({
    id: id++,
    word: w.word,
    start: Math.max(phrase.start, i === 0 ? phrase.start : phrase.words[i - 1].end),
    end: Math.min(phrase.end, Math.max(w.end, phrase.start + 0.05)),
  }));
}
writeFileSync(`${out}/phrases.json`, JSON.stringify({ seconds, threshold, phrases }, null, 1));

const n = (s) => s.toFixed(2).padStart(6);
const report = [
  `${id} palabras en ${phrases.filter((p) => p.words.length > 0).length} tramos de ${phrases.length}; Whisper tardó ${took.toFixed(0)} s`,
  `descartadas por inventadas o sin sonido: ${dropped.map((w) => `${w.word}@${w.end.toFixed(1)}`).join(" ") || "ninguna"}`,
  "",
  ...phrases.map(
    (p) =>
      `${n(p.start)}-${n(p.end)}  ${p.words.map((w) => w.word).join(" ") || "(sonido sin palabras)"}`,
  ),
].join("\n");
writeFileSync(`${out}/transcripcion.txt`, `${report}\n`);
console.log(report);
