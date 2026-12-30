import { describe, expect, it } from "vitest";
import { EDIT_FPS } from "./framing";
import type { EditPlanScene } from "./plan";
import {
  captionAt,
  captionGroups,
  captionsOf,
  checkEditVoice,
  type EditVoicePart,
  type EditVoiceTake,
  editVoiceDocSchema,
  editVoiceTexts,
  editVoiceTrack,
  fitScenesToVoice,
  voiceMatchesPlan,
  voicePartNeeds,
  voiceWindows,
} from "./voice";

const scene = (over: Partial<EditPlanScene> = {}): EditPlanScene => ({
  asset: "v1",
  from: 0,
  seconds: 3,
  say: "",
  title: "",
  chips: [],
  keepSound: false,
  why: "",
  ...over,
});

/** A part whose words are said one every half second, starting at 0.1 s. */
function part(text: string, seconds?: number): EditVoicePart {
  const words = text.split(" ").map((word, i) => ({
    word,
    start: 0.1 + i * 0.5,
    end: 0.5 + i * 0.5,
  }));
  return {
    text,
    audio: `voice/t1/p${text.length}.wav`,
    seconds: seconds ?? (words.at(-1)?.end ?? 0) + 0.3,
    words,
  };
}

const ai = (...parts: EditVoicePart[]): EditVoiceTake => ({ source: "elevenlabs", parts });

describe("editVoiceTexts y voiceMatchesPlan", () => {
  const plan = {
    scenes: [scene({ say: "Una casa  en Ramallo." }), scene(), scene({ say: "Con quincho." })],
  };

  it("lee el relato de las escenas que hablan, en orden y sin espacios de más", () => {
    expect(editVoiceTexts(plan)).toEqual(["Una casa en Ramallo.", "Con quincho."]);
  });

  it("la voz sirve mientras el relato y su orden no cambien", () => {
    const take = ai(part("Una casa en Ramallo."), part("Con quincho."));
    expect(voiceMatchesPlan(plan, take)).toBe(true);
    // Moving a silent scene or trimming keeps it.
    const [a, b, c] = plan.scenes as [EditPlanScene, EditPlanScene, EditPlanScene];
    expect(voiceMatchesPlan({ scenes: [b, a, { ...c, seconds: 1 }] }, take)).toBe(true);
    expect(voiceMatchesPlan({ scenes: [c, b, a] }, take)).toBe(false);
    expect(voiceMatchesPlan({ scenes: [a, b, { ...c, say: "Con pileta." }] }, take)).toBe(false);
  });

  it("el audio del cliente siempre sirve", () => {
    expect(voiceMatchesPlan(plan, { source: "uploaded", parts: [part("hola")] })).toBe(true);
  });
});

describe("editVoiceTrack", () => {
  it("cada parte suena desde el comienzo de su escena, con sus palabras en segundos del video", () => {
    const plan = {
      scenes: [scene({ say: "Una casa" }), scene(), scene({ say: "con quincho" })],
    };
    const track = editVoiceTrack(plan, ai(part("Una casa"), part("con quincho")));
    expect(track?.clips).toEqual([
      { src: "voice/t1/p8.wav", at: 0, frames: Math.ceil(1.3 * EDIT_FPS) },
      { src: "voice/t1/p11.wav", at: 6 * EDIT_FPS, frames: Math.ceil(1.3 * EDIT_FPS) },
    ]);
    expect(track?.words.map((w) => [w.word, w.start, w.part])).toEqual([
      ["Una", 0.1, 0],
      ["casa", 0.6, 0],
      ["con", 6.1, 1],
      ["quincho", 6.6, 1],
    ]);
  });

  it("una parte larga sigue sobre la escena que no habla y se corta donde habla la siguiente", () => {
    const plan = {
      scenes: [
        scene({ say: "uno dos tres cuatro", seconds: 1 }),
        scene({ seconds: 0.5 }),
        scene({ say: "cinco" }),
      ],
    };
    const track = editVoiceTrack(plan, ai(part("uno dos tres cuatro"), part("cinco")));
    expect(track?.clips[0]?.frames).toBe(1.5 * EDIT_FPS);
    // "cuatro" starts at 1.6 s: cut.
    expect(track?.words.filter((w) => w.part === 0).map((w) => w.word)).toEqual([
      "uno",
      "dos",
      "tres",
    ]);
  });

  it("sin voz, o si ya no corresponde al relato, no suena", () => {
    const plan = { scenes: [scene({ say: "Una casa" }), scene()] };
    expect(editVoiceTrack(plan, null)).toBeNull();
    expect(editVoiceTrack(plan, ai(part("Otra casa")))).toBeNull();
  });

  it("el audio del cliente suena desde el comienzo y el video lo corta", () => {
    const plan = { scenes: [scene({ seconds: 1 }), scene({ seconds: 1 })] };
    const track = editVoiceTrack(plan, { source: "uploaded", parts: [part("a b c d e")] });
    expect(track?.clips).toEqual([{ src: "voice/t1/p9.wav", at: 0, frames: 2 * EDIT_FPS }]);
    expect(track?.words.map((w) => w.word)).toEqual(["a", "b", "c", "d"]);
  });
});

describe("fitScenesToVoice", () => {
  const take = ai(part("uno dos tres cuatro")); // last word ends at 2.0 s: needs 2.4 s
  const length = (seconds: number | null) => () => seconds;

  it("alarga la escena hasta la última palabra más un respiro", () => {
    expect(voicePartNeeds(part("uno dos tres cuatro"))).toBe(2.4);
    const plan = {
      scenes: [scene({ say: "uno dos tres cuatro", seconds: 1.5, from: 2 }), scene()],
    };
    const fitted = fitScenesToVoice(plan, take, length(10));
    expect(fitted.changed).toEqual([1]);
    expect(fitted.plan.scenes[0]).toMatchObject({ seconds: 2.4, from: 2 });
    expect(fitted.plan.scenes[1]).toBe(plan.scenes[1]);
  });

  it("si a la toma no le queda material, empieza antes; si no alcanza, lo más largo posible", () => {
    const plan = { scenes: [scene({ say: "uno dos tres cuatro", seconds: 1, from: 3 })] };
    expect(fitScenesToVoice(plan, take, length(4)).plan.scenes[0]).toMatchObject({
      seconds: 2.4,
      from: 1.6,
    });
    expect(fitScenesToVoice(plan, take, length(2)).plan.scenes[0]).toMatchObject({
      seconds: 2,
      from: 0,
    });
    const fast = { scenes: [scene({ say: "uno dos tres cuatro", seconds: 1, from: 0, speed: 2 })] };
    expect(fitScenesToVoice(fast, take, length(4)).plan.scenes[0]).toMatchObject({
      seconds: 2,
      from: 0,
    });
  });

  it("una foto se alarga sin más; una escena que ya alcanza no cambia", () => {
    const photo = { scenes: [scene({ asset: "f1", say: "uno dos tres cuatro", seconds: 1 })] };
    expect(fitScenesToVoice(photo, take, length(null)).plan.scenes[0]?.seconds).toBe(2.4);
    const long = { scenes: [scene({ say: "uno dos tres cuatro", seconds: 5 })] };
    expect(fitScenesToVoice(long, take, length(10))).toEqual({ plan: long, changed: [] });
  });

  it("no toca nada si la voz ya no corresponde al relato", () => {
    const plan = { scenes: [scene({ say: "otra cosa", seconds: 1 })] };
    expect(fitScenesToVoice(plan, take, length(10)).changed).toEqual([]);
  });
});

describe("checkEditVoice", () => {
  const plan = { scenes: [scene({ say: "uno dos tres cuatro", seconds: 2 }), scene()] };

  it("pide generar la voz, o generarla de nuevo si cambió el relato", () => {
    expect(checkEditVoice(plan, null, "elevenlabs")).toEqual([
      "Falta generar la voz («Generar voz»).",
    ]);
    expect(checkEditVoice(plan, ai(part("otra cosa")), "elevenlabs")).toEqual([
      "Cambiaste el relato después de generar la voz: generala de nuevo.",
    ]);
  });

  it("marca la escena donde no entra el relato", () => {
    expect(checkEditVoice(plan, ai(part("uno dos tres cuatro")), "elevenlabs")).toEqual([
      "Escena 1: el relato necesita 2,4 s y la escena dura 2 s.",
    ]);
  });

  it("con el audio del cliente: escucharlo y que el video no lo corte", () => {
    const silent = { scenes: [scene({ seconds: 2 }), scene({ seconds: 2 })] };
    expect(checkEditVoice(silent, null, "uploaded")).toHaveLength(1);
    expect(
      checkEditVoice(silent, { source: "uploaded", parts: [part("a", 4.2)] }, "uploaded"),
    ).toEqual([]);
    expect(
      checkEditVoice(silent, { source: "uploaded", parts: [part("a", 6)] }, "uploaded"),
    ).toEqual(["Tu audio dura 6 s y el video 4 s: alargá el video para que no se corte."]);
  });

  it("sin voz, nada", () => {
    expect(checkEditVoice(plan, null, "none")).toEqual([]);
  });
});

describe("voiceWindows", () => {
  it("junta las pausas cortas y separa las largas", () => {
    const words = [
      { word: "a", start: 0, end: 0.5, part: 0 },
      { word: "b", start: 0.8, end: 1, part: 0 },
      { word: "c", start: 3, end: 3.5, part: 1 },
    ];
    expect(voiceWindows(words)).toEqual([
      [0, 30],
      [90, 105],
    ]);
  });
});

describe("subtítulos", () => {
  const words = [
    { word: "Una", start: 0, end: 0.3, part: 0 },
    { word: "casa", start: 0.3, end: 0.6, part: 0 },
    { word: "en", start: 0.6, end: 0.7, part: 0 },
    { word: "Ramallo,", start: 0.7, end: 1.2, part: 0 },
    { word: "con", start: 1.4, end: 1.6, part: 0 },
    { word: "quincho.", start: 1.6, end: 2, part: 0 },
    { word: "Reservá", start: 6, end: 6.5, part: 1 },
  ];

  it("grupos de hasta tres palabras, cortando en la puntuación y entre partes", () => {
    const groups = captionGroups(words);
    expect(groups.map((g) => g.words.map((w) => w.word).join(" "))).toEqual([
      "Una casa en",
      "Ramallo,",
      "con quincho.",
      "Reservá",
    ]);
    expect(groups.map((g) => [g.start, g.end])).toEqual([
      [0, 0.7],
      [0.7, 1.4],
      [1.4, 2.5],
      [6, 7],
    ]);
  });

  it("no junta lo que queda a los lados de una palabra que dice un texto grande, y le deja lugar", () => {
    const said = (word: string, start: number, hidden = false) => ({
      part: 0,
      word,
      start,
      end: start + 0.3,
      hidden,
    });
    const groups = captionGroups([
      said("las", 0),
      said("mejores", 0.3),
      said("transiciones", 0.7, true),
      said("este", 1.4),
      said("editor.", 1.7),
    ]);
    expect(groups.map((g) => g.words.map((w) => w.word).join(" "))).toEqual([
      "las mejores",
      "este editor.",
    ]);
    expect(groups[0]?.end).toBe(0.7);
  });

  it("muestra el grupo de cada momento, y nada en las pausas largas", () => {
    const groups = captionGroups(words);
    expect(captionAt(groups, 1.5)?.words[0]?.word).toBe("con");
    expect(captionAt(groups, 4)).toBeNull();
  });

  it("sin elegir: se ven si hay voz, abajo y medianos", () => {
    expect(captionsOf({}, "9x16", "elevenlabs")).toEqual({ show: true, y: 0.72, size: "medium" });
    expect(captionsOf({}, "16x9", "none").show).toBe(false);
    const chosen = { show: false, y: 0.3, size: "large" } as const;
    expect(captionsOf({ captions: chosen }, "9x16", "elevenlabs")).toBe(chosen);
  });
});

describe("editVoiceDocSchema", () => {
  it("valida el documento de la voz", () => {
    const doc = {
      source: "elevenlabs",
      fingerprint: "x",
      voiceId: "abc",
      model: "eleven_v3",
      speed: null,
      characters: 30,
      parts: [part("Una casa")],
    };
    expect(editVoiceDocSchema.safeParse(doc).success).toBe(true);
    expect(editVoiceDocSchema.safeParse({ ...doc, parts: [] }).success).toBe(false);
  });
});
