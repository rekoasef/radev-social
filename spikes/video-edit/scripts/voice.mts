// Voice-over of plan.json with ElevenLabs (it spends credits): pnpm voice
import { readFileSync, writeFileSync } from "node:fs";
import { createElevenLabsProvider } from "@radev/ai";

const plan = JSON.parse(readFileSync("plan.json", "utf8")) as {
  voiceId: string;
  speed: number;
  scenes: { say: string }[];
};
const tts = createElevenLabsProvider();
if (!tts) throw new Error("Falta ELEVENLABS_API_KEY");
const texts = plan.scenes.map((s) => s.say);
const r = await tts.synthesize({ texts, voiceId: plan.voiceId, speed: plan.speed });
if (!r.ok) throw new Error(r.error.message);
writeFileSync("public/voice.mp3", r.audio);
writeFileSync("src/voice.json", JSON.stringify({ words: r.words }, null, 1));
console.log(`${r.characters} caracteres, ${r.words.length} palabras.`);
console.log(JSON.stringify(r.words));
