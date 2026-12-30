import { describe, expect, it } from "vitest";
import type { Transcript } from "../transcript";
import {
  behindRuns,
  bigLayout,
  bigTop,
  CAMERA_WIDE,
  fillOf,
  headTop,
  type Matte,
  matteSize,
  openShots,
  placeBehind,
} from "./big";
import { cutPieces, wordFrame } from "./cut";
import {
  addBig,
  removeBig,
  setBigText,
  setHookBehind,
  setWordsKept,
  tidyCameraTexts,
} from "./edit";
import {
  type CameraCatalog,
  type CameraPlanAnswer,
  cameraPlanDoc,
  cameraPlanDocSchema,
  checkCameraTexts,
  withoutBadParts,
} from "./plan";
import { cameraPlanJson } from "./prompts";
import { cameraVideoProps } from "./props";

const FRAME = { width: 1080, height: 1920 };

/** A word every half second: 0-9, a second of pause, 10-19, another, 20-29. */
const said: Transcript = {
  seconds: 20,
  phrases: [
    "cuando compras ropa la bolsa es lo primero que tiras",
    "nosotros hacemos bolsas de tela para todos los dias siempre",
    "la de plastico se va directo a la basura hoy",
  ].map((text, p) => {
    const start = 1 + p * 6;
    const words = text.split(" ").map((word, i) => ({
      id: p * 10 + i,
      word,
      start: start + i / 2,
      end: start + (i + 1) / 2,
    }));
    return { start, end: start + 5, words };
  }),
};
const catalog: CameraCatalog = {
  clips: [{ assetId: "a2", ref: "v2", seconds: 6 }],
  moments: [
    {
      id: "v2.1",
      clip: "v2",
      from: 0,
      to: 5,
      shows: "Tela",
      goesWith: [],
      steady: true,
      focus: "center",
    },
  ],
};
const doc = (over: Partial<CameraPlanAnswer> = {}) =>
  cameraPlanDoc(
    {
      idea: "Las bolsas.",
      pieces: [0, 10, 20].map((first) => ({ first, last: first + 9, why: "" })),
      covers: [],
      spelling: [],
      strong: [],
      hook: "",
      signs: [],
      big: [],
      steps: [],
      compare: null,
      mark: null,
      panel: null,
      demos: [],
      asks: [],
      openings: [],
      closing: "",
      logoAt: null,
      look: null,
      music: { beatAt: 10, silence: null },
      camera: null,
      effects: null,
      labels: [],
      graphics: [],
      orders: [],
      color: null,
      removed: [],
      doubts: [],
      ...over,
    },
    said,
    catalog,
    { assetId: "rec", request: null },
  );
const video = (id: string, ref: string) => ({
  id,
  ref,
  kind: "video" as const,
  preparedFile: `edits/e1/prepared/${ref}.mp4`,
  width: 1080,
  height: 1920,
  seconds: 30,
  preparedAt: new Date(),
  problem: null,
});
const build = (plan: ReturnType<typeof doc>) => {
  const props = cameraVideoProps({
    edit: { id: "e1", format: "9x16" },
    plan,
    transcript: said,
    assets: [video("rec", "v1"), video("a2", "v2")],
    brand: { accent: null, font: null },
    brandLogo: null,
    copies: "render",
    base: "",
  });
  if (!props) throw new Error("no props");
  return props;
};
const frameOf = (plan: ReturnType<typeof doc>, id: number) =>
  wordFrame(said, cutPieces(said, plan.pieces), id, "start");

describe("the big words the AI chooses (C7)", () => {
  const why = (over: Partial<CameraPlanAnswer>) =>
    checkCameraTexts(doc(over), said).map((p) => [p.big, p.message]);

  it("accepts what is said, with its accents, and goes back to the AI the same way", () => {
    const big = [
      { at: 16, text: "Todos los días" },
      { at: 28, text: "¡Basura!" },
    ];
    expect(why({ big })).toEqual([]);
    expect(JSON.parse(cameraPlanJson(doc({ big }), catalog)).big).toEqual(big);
  });

  it("refuses what is not said there, too many words, one that left or out of order", () => {
    expect(why({ big: [{ at: 28, text: "3 bolsas" }] })[0]?.[1]).toContain("copialo tal cual");
    expect(why({ big: [{ at: 12, text: "bolsas de tela para" }] })[0]?.[1]).toContain(
      "a 3 palabras",
    );
    expect(
      why({ pieces: [{ first: 0, last: 19, why: "" }], big: [{ at: 28, text: "basura" }] }),
    ).toEqual([]); // the talk itself is wrong: that is said elsewhere
    expect(
      why({
        pieces: [0, 10].map((first) => ({ first, last: first + 9, why: "" })),
        big: [{ at: 28, text: "basura" }],
      })[0]?.[1],
    ).toContain("no quedaron");
    expect(
      why({
        big: [
          { at: 16, text: "todos los dias" },
          { at: 17, text: "los dias" },
        ],
      }),
    ).toMatchObject([[1, expect.stringContaining("se pisa con la anterior")]]);
  });

  it("keeps the one the person asked for over one too close to it (ADR 0053)", () => {
    const big = [
      { at: 24, text: said.phrases.flatMap((p) => p.words).find((w) => w.id === 24)?.word ?? "" },
      { at: 28, text: "basura" },
    ];
    const order = { first: 26, last: 28, asked: "Basura", done: true, how: "Va", keep: true };
    expect(why({ big })).toMatchObject([[1, expect.stringContaining("a menos de 5 segundos")]]);
    expect(why({ big, orders: [order] })).toMatchObject([[0, expect.stringContaining("sacala")]]);
  });

  it("says an order was not done when its text goes out", () => {
    const order = { first: 26, last: 28, asked: "Basura", done: true, how: "Va", keep: true };
    const plan = doc({ big: [{ at: 28, text: "bolsa" }], orders: [order] });
    const left = withoutBadParts(plan, checkCameraTexts(plan, said));
    expect(left?.big).toEqual([]);
    expect(left?.orders?.[0]).toMatchObject({ done: false, how: expect.stringContaining("bolsa") });
  });

  it("refuses one under a take or while another text is there, and leaves only that one out", () => {
    const cover = {
      first: 12,
      last: 14,
      moment: "v2.1",
      from: 0,
      link: "same" as const,
      why: "",
    };
    const plan = doc({
      hook: "Lo primero que tirás",
      covers: [cover],
      signs: [{ at: 21, text: "1. La de plástico" }],
      big: [
        { at: 2, text: "ropa" },
        { at: 12, text: "bolsas" },
        { at: 22, text: "plastico" },
        { at: 28, text: "basura" },
      ],
    });
    const problems = checkCameraTexts(plan, said);
    expect(problems.map((p) => p.big)).toEqual([0, 1, 2]);
    expect(problems.map((p) => p.message).join(" ")).toMatch(/comienzo.*toma encima.*cartel/);
    expect(withoutBadParts(plan, problems)?.big).toEqual([{ at: 28, text: "basura" }]);
  });
});

describe("the big words by hand (C7)", () => {
  it("are put, changed and taken out, and go with their word", () => {
    let plan = addBig(doc(), 28, "  basura ");
    plan = addBig(plan, 12, "bolsas");
    expect(plan.big).toEqual([
      { at: 12, text: "bolsas" },
      { at: 28, text: "basura" },
    ]);
    expect(tidyCameraTexts(setBigText(plan, 28, "A la basura ")).big?.[1]?.text).toBe(
      "A la basura",
    );
    expect(setBigText(plan, 12, " ").big).toHaveLength(1);
    expect(removeBig(plan, 12).big).toHaveLength(1);
    const out = setWordsKept(plan, said, { first: 28, last: 28 }, false);
    expect(out.ok && out.plan.big).toEqual([{ at: 12, text: "bolsas" }]);
    expect(addBig(doc({ pieces: [{ first: 0, last: 9, why: "" }] }), 28, "basura").big).toEqual([]);
  });
});

describe("the big words on the timeline (C7)", () => {
  it("come in on their word, with the text at the start behind too", () => {
    const plan = doc({ hook: "Para tirar", big: [{ at: 28, text: "basura" }] });
    const props = build(plan);
    expect(props.hook).toBeNull();
    expect(props.behind).toMatchObject([
      { text: "Para tirar", from: 0, frames: 72, at: null, masks: null },
      { text: "basura", from: frameOf(plan, 28), at: 28, masks: null },
    ]);
    expect(props.behind[1]?.frames).toBeGreaterThanOrEqual(15);
    expect(build(setHookBehind(plan, false)).hook).toEqual({ text: "Para tirar", frames: 72 });
  });

  it("are not shown under a take or a sign, and leave before the next one comes", () => {
    const cover = { first: 14, last: 16, moment: "v2.1", from: 0, link: "same" as const, why: "" };
    const plan = doc({
      covers: [cover],
      signs: [{ at: 20, text: "1. Plástico" }],
      big: [
        { at: 12, text: "bolsas" },
        { at: 15, text: "para" },
        { at: 22, text: "plastico" },
        { at: 28, text: "basura" },
      ],
    });
    const props = build(plan);
    expect(props.behind.map((b) => b.at)).toEqual([12, 28]);
    const [first] = props.behind;
    expect((first?.from ?? 0) + (first?.frames ?? 0)).toBeLessThanOrEqual(
      props.covers[0]?.from ?? 0,
    );
  });

  it("do not go on over the next piece once they are said", () => {
    const plan = doc({ big: [{ at: 18, text: "dias siempre" }] });
    const [word] = build(plan).behind;
    const next = cutPieces(said, plan.pieces)[2]?.from;
    expect((word?.from ?? 0) + (word?.frames ?? 0)).toBe(next);
  });

  it("leave a cut made before as it was", () => {
    const { big: _big, hookBehind: _behind, ...old } = doc({ hook: "Para tirar" });
    const props = build(cameraPlanDocSchema.parse(old));
    expect(props.behind).toEqual([]);
    expect(props.hook).toEqual({ text: "Para tirar", frames: 72 });
    expect(props.shots.every((s) => s.zoom > CAMERA_WIDE)).toBe(true);
  });

  it("open the camera while they are there, and it goes back after", () => {
    const shots = [
      { at: 0, zoom: 1.35, soft: false },
      { at: 100, zoom: 1.75, soft: false },
      { at: 150, zoom: 1.97, soft: true },
    ];
    expect(openShots(shots, [{ from: 80, frames: 40 }])).toEqual([
      { at: 0, zoom: 1.35, soft: false },
      { at: 80, zoom: 1, soft: true },
      { at: 100, zoom: 1.06, soft: false },
      { at: 120, zoom: 1.75, soft: true },
      { at: 150, zoom: 1.97, soft: true },
    ]);
    expect(openShots(shots, [{ from: 0, frames: 72 }])[0]).toEqual({ at: 0, zoom: 1, soft: false });
  });
});

describe("where a big word goes (C7)", () => {
  /** A person: a head from `top` on, `wide` across, over the whole height below. */
  const person = (top: number, wide = 0.3): Matte => {
    const [width, height] = [90, 160];
    const alpha = new Uint8Array(width * height);
    for (let y = Math.round(top * height); y < height; y++) {
      for (let x = 0; x < width; x++) {
        if (Math.abs(x / width - 0.5) < wide / 2) alpha[y * width + x] = 255;
      }
    }
    return { width, height, alpha };
  };
  const whole = { x: 1, y: 1 };

  it("makes the letters as big as they fit, in up to three lines", () => {
    expect(bigLayout("BASURA", FRAME).lines).toEqual(["BASURA"]);
    const long = bigLayout("¿Para tirar o para siempre?", FRAME);
    expect(long.lines.length).toBeGreaterThan(1);
    expect(long.lines.join(" ")).toBe("¿Para tirar o para siempre?");
    for (const text of ["SÍ", "BASURA", "PACKAGING", "TODOS LOS DÍAS", "MMMMMMMM MMMMMMMM MMMM"]) {
      const { width, height } = bigLayout(text, FRAME);
      expect(width).toBeLessThanOrEqual(FRAME.width * 0.87);
      expect(height).toBeLessThanOrEqual(FRAME.height * 0.21);
    }
  });

  it("goes over the head, a bit behind it, and never under the phone's bar", () => {
    const layout = bigLayout("BASURA", FRAME);
    const top = bigTop(layout, 0.3, FRAME);
    expect(top * FRAME.height + layout.height).toBeGreaterThan(0.3 * FRAME.height);
    expect(top).toBeLessThan(0.3);
    expect(bigTop(layout, 0.05, FRAME)).toBe(0.07);
  });

  it("finds the head as the recording fills the frame", () => {
    expect(headTop(person(0.25), whole)).toBeCloseTo(0.25, 2);
    // A taller recording is cropped above and below.
    expect(headTop(person(0.25), { x: 1, y: 1.2 })).toBeCloseTo(0.2, 2);
    expect(headTop(person(1), whole)).toBeNull();
    expect(fillOf({ width: 1920, height: 1080 }, FRAME).x).toBeCloseTo(3.16, 2);
  });

  it("counts the most covered line, not the whole text", () => {
    const layout = { size: 200, width: 700, height: 400 };
    const mattes = [person(0.2, 0.4)];
    const whole1 = placeBehind(layout, mattes, whole, FRAME)?.hidden ?? 0;
    const lines = [{ size: 200 }, { size: 200 }];
    expect(placeBehind({ ...layout, lines }, mattes, whole, FRAME)?.hidden).toBeGreaterThan(whole1);
  });

  it("does not move for a hand up in a few frames; in front without air or without a person", () => {
    const usual = Array.from({ length: 9 }, () => person(0.3));
    const place = placeBehind(bigLayout("BASURA", FRAME), usual, whole, FRAME);
    expect(place?.behind).toBe(true);
    expect(
      placeBehind(bigLayout("BASURA", FRAME), [person(0.05), ...usual], whole, FRAME)?.top,
    ).toBe(place?.top);
    expect(placeBehind(bigLayout("BASURA", FRAME), [person(0.02, 0.8)], whole, FRAME)?.behind).toBe(
      false,
    );
    expect(placeBehind(bigLayout("BASURA", FRAME), [person(1)], whole, FRAME)).toBeNull();
  });

  it("asks for the recording's frames, one run per piece of the talk", () => {
    const pieces = [
      { from: 0, frames: 50, source: 300 },
      { from: 50, frames: 40, source: 700 },
    ];
    expect(behindRuns(pieces, { from: 30, frames: 36 })).toEqual([
      { at: 0, source: 330, frames: 20 },
      { at: 20, source: 700, frames: 16 },
    ]);
    expect(matteSize({ width: 1080, height: 1920 })).toEqual({ width: 512, height: 896 });
    expect(matteSize({ width: 1920, height: 1080 })).toEqual({ width: 896, height: 512 });
  });
});
