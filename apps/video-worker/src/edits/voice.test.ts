import type { TtsProvider, TtsRequest } from "@radev/ai";
import type { EditFailure } from "@radev/core";
import type { Edit, EditAsset, EditDocumentOut } from "@radev/db";
import type { EditPlanDoc, EditVoiceDoc } from "@radev/video";
import { describe, expect, it } from "vitest";
import { createLogger } from "../logger";
import { type VoiceEditDeps, voiceEdit } from "./voice";

const at = new Date("2026-12-09T12:00:00Z");
const RATE = 48_000;

const edit = (over: Partial<Edit> = {}): Edit => ({
  id: "e1",
  kind: "takes",
  brandId: null,
  name: "Casa",
  brief: "Un aviso de la casa.",
  facts: "",
  format: "9x16",
  voiceSource: "elevenlabs",
  voiceId: null,
  stage: "voicing",
  pausedAt: null,
  pauseReason: null,
  resumeAt: null,
  failure: null,
  note: null,
  scriptRequest: null,
  publishRequest: null,
  approvedAt: null,
  originalsDeletedAt: null,
  createdAt: at,
  updatedAt: at,
  ...over,
});

const asset = (ref: string, over: Partial<EditAsset> = {}): EditAsset => ({
  id: `id-${ref}`,
  editId: "e1",
  ref,
  kind: "video",
  recording: false,
  originalName: `${ref}.mov`,
  file: `edits/e1/original/${ref}.mov`,
  mime: "video/quicktime",
  bytes: 1000,
  seconds: 20,
  width: 1080,
  height: 1920,
  preparedFile: `edits/e1/prepared/${ref}.mp4`,
  frames: [],
  faces: null,
  preparedAt: at,
  problem: null,
  createdAt: at,
  ...over,
});

const scene = (say: string, seconds: number) => ({
  asset: "v1",
  from: 0,
  seconds,
  say,
  title: "",
  chips: [],
  keepSound: false,
  why: "",
});

const plan: EditPlanDoc = {
  idea: "Un aviso.",
  scenes: [scene("Una casa en Ramallo.", 1), scene("", 3), scene("Reservá ya.", 4)],
  end: null,
  music: { asset: null, volume: 0.2 },
  missing: [],
  discarded: [],
  questions: [],
  request: null,
};

/** A fake ElevenLabs: one word every 0.4 s, the take 0.3 s longer than the last word. */
function fakeTts(requests: TtsRequest[]): TtsProvider {
  return {
    id: "elevenlabs",
    synthesize: async (request) => {
      requests.push(request);
      const words = request.texts
        .join(" ")
        .split(/\s+/)
        .map((word, i) => ({ word, start: i * 0.4, end: i * 0.4 + 0.3 }));
      return {
        ok: true,
        audio: Buffer.from("mp3"),
        mime: "audio/mpeg",
        words,
        characters: request.texts.join(" ").length,
        model: "eleven_v3",
        durationMs: 900,
      };
    },
  };
}

function setup(over: { edit?: Edit; voiceDoc?: unknown; tts?: TtsProvider | null } = {}) {
  const requests: TtsRequest[] = [];
  const files = new Map<string, Uint8Array>();
  const calls = {
    completed: [] as EditDocumentOut[][],
    failed: [] as EditFailure[],
    tts: [] as number[],
  };
  let takes = 0;
  const deps: VoiceEditDeps = {
    getEdit: async () => over.edit ?? edit(),
    currentPlan: async () => ({ version: 3, data: plan }),
    currentVoice: async () => (over.voiceDoc ? { data: over.voiceDoc } : null),
    listAssets: async () => [
      asset("v1"),
      asset("a1", { kind: "voice", preparedFile: "edits/e1/prepared/a1.m4a", seconds: 6 }),
    ],
    voice: async () => ({ externalId: "voz-1", speed: 1.05 }),
    tts: over.tts === undefined ? fakeTts(requests) : over.tts,
    // 6 seconds of silence, whatever comes in.
    decode: async () => new Int16Array(6 * RATE),
    decodeFile: async () => new Int16Array(5 * RATE),
    listen: async () => [
      { word: "Hola,", start: 0.2, end: 0.6 },
      { word: "vecinos", start: 0.7, end: 1.2 },
    ],
    readFile: async (path) => files.get(path),
    writeFile: async (path, bytes) => {
      files.set(path, bytes);
    },
    absolute: (path) => `/media/${path}`,
    complete: async (_id, documents) => {
      calls.completed.push(documents);
      return { ok: true, from: "voicing", to: "editing" };
    },
    recordTts: async (_id, usage) => {
      calls.tts.push(usage.characters);
    },
    fail: async (_id, failure) => {
      calls.failed.push(failure);
    },
    takeId: () => `t${++takes}`,
    now: () => at,
    log: createLogger({ service: "test" }, "error"),
  };
  return { deps, calls, files, requests };
}

const voiceOf = (documents: EditDocumentOut[] | undefined) =>
  documents?.find((d) => d.kind === "voice")?.data as EditVoiceDoc | undefined;

describe("voiceEdit", () => {
  it("pays the whole narration in one request, cut by scene, and lengthens the short scenes", async () => {
    const { deps, calls, files, requests } = setup();
    expect(await voiceEdit(deps, { editId: "e1" })).toBe("voiced");
    expect(requests).toHaveLength(1);
    expect(requests[0]).toMatchObject({
      texts: ["Una casa en Ramallo.", "Reservá ya."],
      voiceId: "voz-1",
      speed: 1.05,
    });
    const voice = voiceOf(calls.completed[0]);
    expect(voice?.parts.map((p) => [p.text, p.audio, p.words.length])).toEqual([
      ["Una casa en Ramallo.", "voice/t1/p01.wav", 4],
      ["Reservá ya.", "voice/t1/p02.wav", 2],
    ]);
    expect(files.has("edits/e1/voice/t1/p01.wav")).toBe(true);
    expect(files.has("edits/e1/voice/take.json")).toBe(true);
    expect(calls.tts).toEqual([32]);
    // "Ramallo." ends at 1.5 s: the first scene (1 s) needs 1.9 s. The last one already fits.
    const fitted = calls.completed[0]?.find((d) => d.kind === "plan")?.data as EditPlanDoc;
    expect(fitted.scenes.map((s) => s.seconds)).toEqual([1.9, 3, 4]);
  });

  it("reuses a take already paid for the same text and voice (also one left by a cut job)", async () => {
    const first = setup();
    await voiceEdit(first.deps, { editId: "e1" });
    const doc = voiceOf(first.calls.completed[0]);

    const again = setup({ voiceDoc: doc });
    again.deps.readFile = first.deps.readFile;
    expect(await voiceEdit(again.deps, { editId: "e1" })).toBe("voiced");
    expect(again.requests).toHaveLength(0);
    expect(again.calls.tts).toEqual([]);

    // No document saved, but take.json on disk.
    const cut = setup();
    cut.deps.readFile = first.deps.readFile;
    await voiceEdit(cut.deps, { editId: "e1" });
    expect(cut.requests).toHaveLength(0);
  });

  it("another voice pays again", async () => {
    const first = setup();
    await voiceEdit(first.deps, { editId: "e1" });
    const other = setup({ voiceDoc: voiceOf(first.calls.completed[0]) });
    other.deps.readFile = first.deps.readFile;
    other.deps.voice = async () => ({ externalId: "voz-2", speed: null });
    await voiceEdit(other.deps, { editId: "e1" });
    expect(other.requests).toHaveLength(1);
  });

  it("without credits, it stops with a message and «Reintentar»", async () => {
    const tts: TtsProvider = {
      id: "elevenlabs",
      synthesize: async () => ({
        ok: false,
        error: { kind: "no_credits", message: "quota_exceeded" },
      }),
    };
    const { deps, calls } = setup({ tts });
    expect(await voiceEdit(deps, { editId: "e1" })).toBe("failed");
    expect(calls.failed[0]).toMatchObject({ stage: "voicing", retryable: true });
    expect(calls.failed[0]?.message).toContain("créditos");
    expect(calls.completed).toEqual([]);
  });

  it("with the client's recording, Whisper listens to it and nothing is paid", async () => {
    const { deps, calls, requests } = setup({ edit: edit({ voiceSource: "uploaded" }) });
    expect(await voiceEdit(deps, { editId: "e1" })).toBe("voiced");
    expect(requests).toHaveLength(0);
    const voice = voiceOf(calls.completed[0]);
    expect(voice).toMatchObject({ source: "uploaded", characters: 0 });
    expect(voice?.parts[0]).toMatchObject({ text: "Hola, vecinos", seconds: 5 });
    expect(calls.completed[0]).toHaveLength(1);
  });

  it("hears a recording once, and again if it was heard before the aligned times", async () => {
    const first = setup({ edit: edit({ voiceSource: "uploaded" }) });
    await voiceEdit(first.deps, { editId: "e1" });
    const doc = voiceOf(first.calls.completed[0]);

    const again = async (voiceDoc: unknown) => {
      const { deps, files } = setup({ edit: edit({ voiceSource: "uploaded" }), voiceDoc });
      for (const [path, bytes] of first.files) files.set(path, bytes);
      let heard = 0;
      const listen = deps.listen;
      deps.listen = (path) => {
        heard++;
        return listen(path);
      };
      await voiceEdit(deps, { editId: "e1" });
      return heard;
    };
    expect(await again(doc)).toBe(0);
    expect(await again({ ...doc, fingerprint: "own:edits/e1/prepared/a1.m4a" })).toBe(1);
  });

  it("without Whisper on the machine, it says so and does not retry", async () => {
    const { deps, calls } = setup({ edit: edit({ voiceSource: "uploaded" }) });
    deps.listen = async () => {
      throw new Error("Whisper no está instalado en esta máquina.");
    };
    expect(await voiceEdit(deps, { editId: "e1" })).toBe("failed");
    expect(calls.failed[0]).toMatchObject({ retryable: false });
  });

  it("does nothing outside «voicing» or after a failure", async () => {
    for (const e of [
      edit({ stage: "editing" }),
      edit({ failure: { stage: "voicing", message: "x", retryable: true, at: at.toISOString() } }),
    ]) {
      const { deps, requests } = setup({ edit: e });
      expect(await voiceEdit(deps, { editId: "e1" })).toBe("skipped");
      expect(requests).toHaveLength(0);
    }
  });
});
