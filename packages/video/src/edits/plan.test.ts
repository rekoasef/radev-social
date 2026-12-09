import { describe, expect, it } from "vitest";
import { checkEditCheckAnswer, editCheckDocSchema, editCheckDoubts } from "./check";
import {
  checkEditPlan,
  type EditPlan,
  type EditPlanContext,
  editPlanSchema,
  needsNewVoice,
} from "./plan";

// The house in Ramallo (spikes/video-edit/plan.json), the first edit that the operator liked.
const context: EditPlanContext = {
  brief: "Un video para publicitar la casa y el lugar, con voz de publicidad.",
  facts: "Airbnb en Ramallo. 2 piezas, para 4 personas. Pileta, parrilla, quincho y gimnasio.",
  voice: "elevenlabs",
  assets: [
    { ref: "v1", kind: "video", seconds: 76 },
    { ref: "v2", kind: "video", seconds: 7 },
    { ref: "v3", kind: "video", seconds: 16 },
    { ref: "v4", kind: "video", seconds: 19 },
    { ref: "f1", kind: "photo", seconds: null },
    { ref: "m1", kind: "music", seconds: 120 },
    { ref: "logo1", kind: "logo", seconds: null },
  ],
};

const scene = (over: Partial<EditPlan["scenes"][number]> = {}): EditPlan["scenes"][number] => ({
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

const house: EditPlan = {
  idea: "Una escapada de fin de semana en Ramallo.",
  scenes: [
    scene({
      asset: "v4",
      from: 9,
      say: "¿Y si este finde te olvidás de la ciudad?",
      title: "¿Y SI ESTE FINDE…?",
    }),
    scene({
      asset: "v1",
      from: 17,
      say: "Dos habitaciones, para cuatro personas.",
      chips: ["2 habitaciones", "4 personas"],
    }),
    scene({
      asset: "f1",
      say: "Pileta, parrilla, quincho y hasta gimnasio.",
      chips: ["Pileta", "Gimnasio"],
    }),
    scene({ asset: "v3", from: 6.5, say: "Cortá la leña,", keepSound: true }),
    scene({ asset: "v2", from: 1, say: "prendé el fuego, y quedate sin apuro." }),
    scene({ asset: "v1", from: 39, say: "Consultá tu fecha." }),
  ],
  end: { title: "Tu escapada en Ramallo", cta: "Consultá tu fecha" },
  music: { asset: null, volume: 0.25 },
  missing: [],
  discarded: [],
  questions: [],
};

describe("edit plan", () => {
  it("the house's plan passes the schema and the code's checks", () => {
    expect(editPlanSchema.parse(house)).toEqual(house);
    expect(checkEditPlan(house, context)).toEqual([]);
  });

  it("refuses a scene with a file that does not exist or cannot be shown", () => {
    const plan = { ...house, scenes: [scene({ asset: "v9" }), ...house.scenes.slice(1)] };
    expect(checkEditPlan(plan, context)).toEqual(["Escena 1: no hay ningún archivo «v9»."]);
    plan.scenes[0] = scene({ asset: "m1" });
    expect(checkEditPlan(plan, context)).toEqual(["Escena 1: «m1» no es un video ni una foto."]);
  });

  it("refuses a span past the end of its take, and a photo that does not start at 0", () => {
    const plan = { ...house, scenes: [...house.scenes] };
    plan.scenes[4] = scene({ asset: "v2", from: 5, seconds: 3 });
    plan.scenes[2] = scene({ asset: "f1", from: 2 });
    expect(checkEditPlan(plan, context)).toEqual([
      "Escena 3: «f1» es una foto; empieza en el segundo 0.",
      "Escena 5: el tramo termina en el segundo 8 y «v2» dura 7 s.",
    ]);
  });

  it("refuses a video that was not measured yet", () => {
    const unmeasured = {
      ...context,
      assets: context.assets.map((a) => (a.ref === "v2" ? { ...a, seconds: null } : a)),
    };
    expect(checkEditPlan(house, unmeasured)).toEqual([
      "Escena 5: todavía no se midió cuánto dura «v2».",
    ]);
  });

  it("refuses numbers that the operator did not give (rule 9), in words too", () => {
    const plan = { ...house, scenes: [...house.scenes] };
    plan.scenes[1] = scene({
      say: "Tres habitaciones a 200 metros del río.",
      chips: ["4 personas"],
    });
    expect(checkEditPlan(plan, context)).toEqual(["Escena 2: 200, 3 no están en lo que cargaste."]);
    const end = { ...house, end: { title: "Desde $50.000", cta: "Consultá" } };
    expect(checkEditPlan(end, context)).toEqual(["Placa final: 50000 no está en lo que cargaste."]);
  });

  it("checks the AI's title and chips also when it sends an empty list of texts", () => {
    const plan = { ...house, scenes: [...house.scenes] };
    plan.scenes[1] = scene({ chips: ["Desde 9 €"], texts: [] });
    expect(checkEditPlan(plan, context)).toEqual(["Escena 2: 9 no está en lo que cargaste."]);
  });

  it("refuses a voice that does not fit its scene", () => {
    const plan = { ...house, scenes: [...house.scenes] };
    plan.scenes[3] = scene({
      asset: "v3",
      seconds: 2,
      say: "Cortá la leña con tus propias manos mientras cae el sol sobre el campo.",
    });
    expect(checkEditPlan(plan, context)).toEqual([
      "Escena 4: el relato (14 palabras) no entra en 2 s.",
    ]);
  });

  it("keeps the video between 10 and 90 seconds", () => {
    const short = { ...house, end: null, scenes: house.scenes.slice(0, 3) };
    expect(checkEditPlan(short, context)).toEqual([
      "El video dura 9 s: tiene que durar entre 10 y 90.",
    ]);
  });

  it("marks the texts of the last scene: the end card hides them", () => {
    const covered = {
      ...house,
      scenes: [...house.scenes.slice(0, -1), scene({ seconds: 4, chips: ["Mar a dom"] })],
    };
    expect(checkEditPlan(covered, context)).toEqual([
      `Escena ${house.scenes.length}: la placa final la tapa y no se lee «Mar a dom». Pasalo a otra escena o a la placa.`,
    ]);
    // Without an end card they are seen; the narration is heard under the card anyway.
    expect(checkEditPlan({ ...covered, end: null }, context)).toEqual([]);
    const spoken = {
      ...covered,
      scenes: [...house.scenes.slice(0, -1), scene({ say: "Te esperamos." })],
    };
    expect(checkEditPlan(spoken, context)).toEqual([]);
  });

  it("agrees with the voice the operator chose", () => {
    expect(checkEditPlan(house, { ...context, voice: "none" })).toHaveLength(6);
    const silent = { ...house, scenes: house.scenes.map((s) => ({ ...s, say: "" })) };
    expect(checkEditPlan(silent, { ...context, voice: "none" })).toEqual([]);
    // The operator's own voice: the plan writes no narration.
    expect(checkEditPlan(silent, { ...context, voice: "uploaded" })).toEqual([]);
    expect(checkEditPlan(house, { ...context, voice: "uploaded" })[0]).toMatch(
      /la grabó el cliente/,
    );
    expect(checkEditPlan(silent, context)).toEqual([
      "El video va con voz y ninguna escena tiene relato.",
    ]);
  });

  it("the music is generated or an uploaded music file", () => {
    expect(checkEditPlan({ ...house, music: { asset: "m1", volume: 0.3 } }, context)).toEqual([]);
    expect(checkEditPlan({ ...house, music: { asset: "v1", volume: 0.3 } }, context)).toEqual([
      "La música «v1» no es un archivo de música subido.",
    ]);
  });
});

describe("a correction by hand", () => {
  it("pays for the voice again only if what is said changed", () => {
    const takes = {
      ...house,
      scenes: house.scenes.map((s, i) => (i === 0 ? { ...s, asset: "v1", from: 2 } : s)),
      music: { asset: "m1", volume: 0.5 },
    };
    expect(needsNewVoice(house, takes)).toBe(false);
    const titles = { ...house, scenes: house.scenes.map((s) => ({ ...s, title: "OTRO" })) };
    expect(needsNewVoice(house, titles)).toBe(false);
    const text = {
      ...house,
      scenes: house.scenes.map((s, i) => (i === 5 ? { ...s, say: "Reservá ya." } : s)),
    };
    expect(needsNewVoice(house, text)).toBe(true);
    const order = { ...house, scenes: [...house.scenes].reverse() };
    expect(needsNewVoice(house, order)).toBe(true);
  });
});

describe("plan check", () => {
  const answer = {
    scenes: [
      { scene: 1, seen: "Casa desde el aire", ok: true, problem: "" },
      { scene: 2, seen: "Pileta y árboles", ok: false, problem: "No se distingue el quincho." },
    ],
  };

  it("needs one entry per scene", () => {
    expect(checkEditCheckAnswer(answer, 2)).toEqual([]);
    expect(checkEditCheckAnswer(answer, 3)).toEqual(["Falta la escena 3."]);
    const twice = { scenes: [...answer.scenes, ...answer.scenes.slice(0, 1)] };
    expect(checkEditCheckAnswer(twice, 2)).toEqual(["La escena 1 está dos veces."]);
  });

  it("keeps the plan version it checked and shows its doubts", () => {
    const doc = editCheckDocSchema.parse({ ...answer, planVersion: 3 });
    expect(editCheckDoubts(doc).map((s) => s.scene)).toEqual([2]);
  });
});
