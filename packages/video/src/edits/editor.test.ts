import { describe, expect, it } from "vitest";
import {
  deleteScene,
  duplicateScene,
  editSceneAt,
  editSceneStarts,
  insertScene,
  motionZoom,
  moveScene,
  normalizeEditPlan,
  setSceneSpeed,
  slideScene,
  splitScene,
  textsFromAi,
  trimScene,
} from "./editor";
import { checkFrameArgs, checkFrameTimes, sceneFraming } from "./framing";
import {
  checkEditPlan,
  type EditPlan,
  type EditPlanContext,
  type EditPlanScene,
  sceneSpan,
} from "./plan";

const scene = (over: Partial<EditPlanScene> = {}): EditPlanScene => ({
  asset: "v1",
  from: 2,
  seconds: 4,
  say: "",
  title: "",
  chips: [],
  keepSound: false,
  why: "",
  ...over,
});

const ids = () => {
  let n = 0;
  return () => `n${++n}`;
};

const plan = (scenes: EditPlanScene[]) => ({ scenes });
const full = (scenes: EditPlanScene[]): EditPlan => ({
  idea: "Prueba",
  scenes,
  end: null,
  music: { asset: null, volume: 0.5 },
  missing: [],
  discarded: [],
  questions: [],
});

describe("textsFromAi", () => {
  it("pone el título arriba y los datos debajo, entrando de a uno", () => {
    const texts = textsFromAi(scene({ title: "¿Y SI…?", chips: ["Pileta", "Quincho"] }), "9x16");
    expect(texts.map((t) => [t.style, t.text, t.y, t.from])).toEqual([
      ["title", "¿Y SI…?", 0.22, 0],
      ["chip", "Pileta", 0.42, 0.2],
      ["chip", "Quincho", 0.49, 0.6],
    ]);
  });

  it("sin título, los datos empiezan arriba; en horizontal, más separados", () => {
    const texts = textsFromAi(scene({ chips: ["A", "B"] }), "16x9");
    expect(texts.map((t) => t.y)).toEqual([0.22, 0.35]);
  });
});

describe("normalizeEditPlan", () => {
  it("una lista de textos vacía no borra el título ni los datos de la IA", () => {
    const out = normalizeEditPlan(
      plan([scene({ title: "Hola", chips: ["48 horas"], texts: [] })]),
      "16x9",
    );
    expect(out.scenes[0]?.texts?.map((t) => t.text)).toEqual(["Hola", "48 horas"]);
    expect(normalizeEditPlan(out, "16x9").scenes[0]?.texts).toHaveLength(2);
    // Borrados a mano: el plan guardado deja vacíos el título y los datos, y no vuelven.
    const cleared = { ...out, scenes: out.scenes.map((s) => ({ ...s, texts: [] })) };
    expect(normalizeEditPlan(cleared, "16x9").scenes[0]?.texts).toEqual([]);
  });

  it("da identificadores por el lugar y pasa el título y los datos a textos", () => {
    const out = normalizeEditPlan(plan([scene({ title: "Hola" }), scene()]), "9x16");
    expect(out.scenes.map((s) => s.id)).toEqual(["s1", "s2"]);
    expect(out.scenes[0]?.title).toBe("");
    expect(out.scenes[0]?.texts?.map((t) => [t.id, t.text])).toEqual([["s1-t1", "Hola"]]);
    expect(out.scenes[1]?.texts).toEqual([]);
  });

  it("respeta los identificadores que hay y arregla los repetidos", () => {
    const out = normalizeEditPlan(plan([scene({ id: "a" }), scene({ id: "a" })]), "9x16");
    expect(out.scenes.map((s) => s.id)).toEqual(["a", "s2"]);
  });

  it("un plan viejo da siempre los mismos identificadores", () => {
    const old = plan([scene({ chips: ["X"] }), scene()]);
    expect(normalizeEditPlan(old, "9x16")).toEqual(normalizeEditPlan(old, "9x16"));
  });

  it("deja los textos del editor como están", () => {
    const own = normalizeEditPlan(plan([scene({ title: "Hola" })]), "9x16");
    const moved = {
      ...own,
      scenes: own.scenes.map((s) => ({
        ...s,
        texts: (s.texts ?? []).map((t) => ({ ...t, y: 0.5 })),
      })),
    };
    expect(normalizeEditPlan(moved, "9x16").scenes[0]?.texts?.[0]?.y).toBe(0.5);
  });
});

describe("sumar una escena del material", () => {
  const two = plan([scene({ id: "a" }), scene({ id: "b" })]);
  const ids = (p: { scenes: EditPlanScene[] }) => p.scenes.map((s) => s.id);
  let n = 0;
  const newId = () => `n${++n}`;

  it("entra donde se suelta, 3 s desde el comienzo de la toma", () => {
    const out = insertScene(two, 1, { ref: "v7", kind: "video", seconds: 20 }, newId);
    expect(ids(out)).toEqual(["a", "n1", "b"]);
    expect(out.scenes[1]).toMatchObject({ asset: "v7", from: 0, seconds: 3, say: "", texts: [] });
    expect(ids(insertScene(two, 9, { ref: "f1", kind: "photo", seconds: null }, newId))).toEqual([
      "a",
      "b",
      "n2",
    ]);
  });

  it("una toma corta entra entera, y con 20 escenas no suma", () => {
    const short = insertScene(two, 0, { ref: "v2", kind: "video", seconds: 1.2 }, newId);
    expect(short.scenes[0]?.seconds).toBe(1.15);
    const full = plan(Array.from({ length: 20 }, (_, i) => scene({ id: `s${i}` })));
    expect(insertScene(full, 0, { ref: "v2", kind: "video", seconds: 9 }, newId)).toBe(full);
  });
});

describe("ordenar, duplicar y borrar", () => {
  const three = plan([scene({ id: "a" }), scene({ id: "b" }), scene({ id: "c" })]);
  const order = (p: { scenes: EditPlanScene[] }) => p.scenes.map((s) => s.id);

  it("mueve una escena a otro lugar", () => {
    expect(order(moveScene(three, 0, 2))).toEqual(["b", "c", "a"]);
    expect(order(moveScene(three, 2, 0))).toEqual(["c", "a", "b"]);
    expect(order(moveScene(three, 1, 9))).toEqual(["a", "c", "b"]);
  });

  it("duplica justo después con identificadores nuevos", () => {
    const withText = plan([
      scene({
        id: "a",
        texts: [{ id: "t", text: "Hola", style: "title", x: 0.5, y: 0.2, from: 0, until: null }],
      }),
    ]);
    const out = duplicateScene(withText, 0, ids());
    expect(order(out)).toEqual(["a", "n1"]);
    expect(out.scenes[1]?.texts?.[0]?.id).toBe("n2");
  });

  it("borra, pero nunca la última escena que queda", () => {
    expect(order(deleteScene(three, 1))).toEqual(["a", "c"]);
    expect(order(deleteScene(plan([scene({ id: "a" })]), 0))).toEqual(["a"]);
  });
});

describe("splitScene", () => {
  it("corta el tramo en dos, con la velocidad", () => {
    const out = splitScene(plan([scene({ id: "a", speed: 2, say: "Hola" })]), 0, 1.5, ids());
    const [first, second] = out.scenes;
    expect([first?.from, first?.seconds, first?.say]).toEqual([2, 1.5, "Hola"]);
    expect([second?.id, second?.from, second?.seconds, second?.say]).toEqual(["n1", 5, 2.5, ""]);
  });

  it("cada texto va con la parte en la que aparece", () => {
    const text = (id: string, from: number, until: number | null) => ({
      id,
      text: id,
      style: "chip" as const,
      x: 0.5,
      y: 0.5,
      from,
      until,
    });
    const out = splitScene(
      plan([scene({ texts: [text("a", 0, 1), text("b", 0.5, null), text("c", 3, 3.5)] })]),
      0,
      2,
      ids(),
    );
    expect(out.scenes[0]?.texts?.map((t) => [t.id, t.until])).toEqual([
      ["a", 1],
      ["b", null],
    ]);
    expect(out.scenes[1]?.texts?.map((t) => [t.id, t.from, t.until])).toEqual([["c", 1, 1.5]]);
  });

  it("el título de la IA queda solo en la primera parte", () => {
    const out = splitScene(plan([scene({ title: "Hola", chips: ["X"] })]), 0, 2, ids());
    expect([out.scenes[1]?.title, out.scenes[1]?.chips]).toEqual(["", []]);
  });

  it("no corta si una parte queda de menos de medio segundo", () => {
    const one = plan([scene()]);
    expect(splitScene(one, 0, 0.2, ids())).toBe(one);
    expect(splitScene(one, 0, 3.8, ids())).toBe(one);
  });
});

describe("trimScene", () => {
  it("el final alarga sin pasar el final de la toma", () => {
    expect(trimScene(scene(), "end", 10, 9).seconds).toBe(7);
    expect(trimScene(scene({ speed: 2 }), "end", 10, 9).seconds).toBe(3.5);
    expect(trimScene(scene(), "end", -10, 9).seconds).toBe(0.5);
  });

  it("el comienzo corre el tramo dentro de la toma", () => {
    expect(trimScene(scene(), "start", 1, 9)).toMatchObject({ from: 3, seconds: 3 });
    expect(trimScene(scene(), "start", -5, 9)).toMatchObject({ from: 0, seconds: 6 });
    expect(trimScene(scene({ speed: 2 }), "start", -0.5, 20)).toMatchObject({
      from: 1,
      seconds: 4.5,
    });
    expect(trimScene(scene(), "start", 9, 9)).toMatchObject({ from: 5.5, seconds: 0.5 });
  });

  it("en una foto, el comienzo solo cambia lo que dura", () => {
    expect(trimScene(scene({ from: 0 }), "start", 1, null)).toMatchObject({ from: 0, seconds: 3 });
  });
});

describe("slideScene", () => {
  it("corre el tramo sin cambiar lo que dura, dentro de la toma", () => {
    expect(slideScene(scene(), 5, 9)).toMatchObject({ from: 5, seconds: 4 });
    expect(slideScene(scene(), 8, 9).from).toBe(5);
    expect(slideScene(scene({ speed: 2 }), 8, 9).from).toBe(1);
    expect(slideScene(scene(), -1, 9).from).toBe(0);
    expect(slideScene(scene({ from: 0 }), 3, null).from).toBe(0);
  });
});

describe("setSceneSpeed", () => {
  it("mantiene el tramo de la toma y cambia lo que dura en el video", () => {
    const fast = setSceneSpeed(scene({ seconds: 4 }), 2);
    expect([fast.speed, fast.seconds, sceneSpan(fast)]).toEqual([2, 2, 4]);
    const slow = setSceneSpeed(fast, 0.5);
    expect([slow.seconds, sceneSpan(slow)]).toEqual([8, 4]);
    expect(setSceneSpeed(scene(), 5).speed).toBe(2);
  });
});

describe("dónde está cada escena", () => {
  const two = plan([scene({ seconds: 2 }), scene({ seconds: 3 })]);

  it("el cuadro en el que empieza cada una", () => {
    expect(editSceneStarts(two)).toEqual([0, 60]);
  });

  it("qué escena se ve en un cuadro y cuánto va de ella", () => {
    expect(editSceneAt(two, 0)).toEqual({ index: 0, seconds: 0 });
    expect(editSceneAt(two, 75)).toEqual({ index: 1, seconds: 0.5 });
  });
});

describe("motionZoom", () => {
  it("auto se mueve más en fotos; acercar, alejar y quieta", () => {
    expect(motionZoom(undefined, "photo")).toEqual([1, 1.08]);
    expect(motionZoom("auto", "video")).toEqual([1, 1.04]);
    expect(motionZoom("out", "video")).toEqual([1.12, 1]);
    expect(motionZoom("none", "photo")).toEqual([1, 1]);
  });
});

describe("el control con lo que se cambia a mano", () => {
  const context: EditPlanContext = {
    brief: "Aviso de la casa",
    facts: "2 habitaciones",
    voice: "none",
    assets: [{ ref: "v1", kind: "video", seconds: 9 }],
  };

  it("el tramo con velocidad tiene que entrar en la toma", () => {
    const errors = checkEditPlan(
      full([scene({ from: 2, seconds: 5, speed: 1.5 }), scene({ seconds: 5 })]),
      context,
    );
    expect(errors).toContain("Escena 1: el tramo termina en el segundo 9,5 y «v1» dura 9 s.");
  });

  it("los textos del editor se controlan: números y tiempos", () => {
    const text = { text: "3 habitaciones", style: "chip" as const, x: 0.5, y: 0.5 };
    const errors = checkEditPlan(
      full([
        scene({ seconds: 5, title: "Ignorado: 7", texts: [{ ...text, from: 6, until: null }] }),
        scene({ seconds: 5, texts: [{ ...text, text: "Hola", from: 2, until: 1 }] }),
      ]),
      context,
    );
    expect(errors).toEqual([
      "Escena 1: el texto «3 habitaciones» aparece después de que termina la escena.",
      "Escena 1: 3 no está en lo que cargaste.",
      "Escena 2: el texto «Hola» se va antes de aparecer.",
    ]);
  });
});

describe("lo que mira el control", () => {
  it("los cuadros cubren el tramo con la velocidad", () => {
    expect(checkFrameTimes({ from: 0, seconds: 1.5, speed: 2 }, "video")).toEqual([0.5, 1.5, 2.5]);
  });

  it("el recorte va por donde lo movió el operador", () => {
    const args = checkFrameArgs("in.mp4", 1, "out.jpg", "9x16", "cover", { x: 0, y: 0.5 });
    expect(args.join(" ")).toContain(
      "crop='min(iw,ih*1080/1920)':'min(ih,iw*1920/1080)':'(iw-min(iw,ih*1080/1920))*0':'(ih-min(ih,iw*1920/1080))*0.5'",
    );
  });

  it("el encuadre elegido a mano gana sobre el automático", () => {
    expect(sceneFraming("16x9", {}, 1080, 1920)).toBe("fit");
    expect(sceneFraming("16x9", { framing: "cover" }, 1080, 1920)).toBe("cover");
    expect(sceneFraming("9x16", { framing: "fit" }, 1920, 1080)).toBe("fit");
  });
});
