// Regenerates a voice-over with ElevenLabs (it spends credits): pnpm voice <aviso|presupuestos>
import { readFileSync, writeFileSync } from "node:fs";
import { createElevenLabsProvider } from "@radev/ai";

const VOICE = "gBTPbHzRd0ZmV75Z5Zk4"; // Carlos Pro, the commercial one (ADR 0027)
const name = process.argv[2];
if (name !== "aviso" && name !== "presupuestos")
  throw new Error("Uso: pnpm voice <aviso|presupuestos>");
const { texts } = JSON.parse(readFileSync("scripts/texts.json", "utf8"))[name] as {
  texts: string[];
};
const tts = createElevenLabsProvider();
if (!tts) throw new Error("Falta ELEVENLABS_API_KEY");
const r = await tts.synthesize({ texts, voiceId: VOICE, speed: 1.12 });
if (!r.ok) throw new Error(r.error.message);
if (name === "aviso") {
  writeFileSync("public/voice.mp3", r.audio);
  writeFileSync("src/voice.json", JSON.stringify({ texts, words: r.words }, null, 1));
} else {
  let i = 0;
  const scenes = texts.map((t) => {
    const from = i;
    i += t.split(/\s+/).length;
    return r.words.slice(from, i);
  });
  writeFileSync("public/voice-presupuestos.mp3", r.audio);
  writeFileSync("src/voice-presupuestos.json", JSON.stringify({ scenes }, null, 1));
}
console.log(`${r.characters} caracteres. Los tiempos cambiaron: revisar las escenas.`);
