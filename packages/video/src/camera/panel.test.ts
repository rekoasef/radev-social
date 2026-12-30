import { describe, expect, it } from "vitest";
import type { Transcript } from "../transcript";
import { cutPieces } from "./cut";
import { addDemo, addScene, dropAsk, setScene, setWordsKept, showPicture } from "./edit";
import {
  type CameraPanelDoc,
  checkPanel,
  colorOn,
  PANEL_HEIGHT,
  type PanelScene,
  panelDown,
  panelOnItsWords,
  panelPlace,
  placePanel,
} from "./panel";
import {
  addToCatalog,
  type CameraPlanDoc,
  cameraPlanDocSchema,
  checkEffectsCount,
  clearUnderPanel,
  withoutBadParts,
} from "./plan";
import { type CameraVideoPropsInput, cameraVideoFrames, cameraVideoProps } from "./props";
import { reviewFrames } from "./review";
import { moveItem, removeItem, stretchItem } from "./timeline";

// Thirty words, one every half second and without pauses: word n starts at n / 2.
const names =
  "hoy te muestro mi editor que pone subtitulos y tambien filtros con mas luminosidad para que tu video se entienda solo sin que toques nada de nada seguime y lo ves".split(
    " ",
  );
const said: Transcript = {
  seconds: names.length / 2,
  phrases: [
    {
      start: 0,
      end: names.length / 2,
      words: names.map((word, id) => ({ id, word, start: id / 2, end: id / 2 + 0.5 })),
    },
  ],
};
const last = names.length - 1;
const item = (at: number, text: string): PanelScene["items"][number] => ({
  at,
  text,
  icon: null,
  photo: null,
});
const scene = (over: Partial<PanelScene> = {}): PanelScene => ({
  kind: "cards",
  at: 6,
  until: 13,
  title: "",
  frame: null,
  captions: false,
  items: [item(7, "Subtitulos"), item(10, "Filtros"), item(13, "Luminosidad")],
  ...over,
});
const panel = (...scenes: PanelScene[]): CameraPanelDoc => ({ scenes, chapters: [] });
const plan = (over: Partial<CameraPlanDoc> = {}): CameraPlanDoc =>
  cameraPlanDocSchema.parse({
    assetId: "a1",
    idea: "Mi editor",
    pieces: [{ first: 0, last, why: "" }],
    covers: [],
    spelling: [],
    removed: [],
    doubts: [],
    request: null,
    camera: [],
    effects: [],
    labels: [],
    panel: panel(scene()),
    ...over,
  });
const pieces = cutPieces(said, plan().pieces);
const frameOf = (id: number) => id * 15 - (pieces[0]?.source ?? 0);

const props = (over: Partial<CameraPlanDoc> = {}, format: "9x16" | "16x9" = "9x16") => {
  const asset = {
    id: "a1",
    ref: "v1",
    kind: "video",
    preparedFile: "edits/e1/prepared/v1.mp4",
    preparedAt: new Date(),
    problem: null,
    recording: true,
    seconds: said.seconds,
    width: format === "9x16" ? 1080 : 1920,
    height: format === "9x16" ? 1920 : 1080,
    faces: null,
  } as unknown as CameraVideoPropsInput["assets"][number];
  const made = cameraVideoProps({
    edit: { id: "e1", format },
    plan: plan(over),
    transcript: said,
    assets: [asset],
    brand: { accent: null, font: null },
    brandLogo: null,
    copies: "render",
    base: "",
  });
  if (!made) throw new Error("no props");
  return made;
};

describe("the panel on the timeline", () => {
  const placed = (...scenes: PanelScene[]) =>
    placePanel(panel(...scenes), said, pieces, { first: 30, last: 400 });

  it("brings each thing in on its word, never before", () => {
    const [only] = placed(scene()).scenes;
    expect(only?.from).toBe(frameOf(6));
    expect(only?.items.map((i) => i.at)).toEqual([frameOf(7), frameOf(10), frameOf(13)]);
  });

  it("stays down, and never empty, between two scenes close to each other", () => {
    const { runs, scenes } = placed(scene(), scene({ at: 16, until: 20, items: [item(17, "A")] }));
    expect(runs).toHaveLength(1);
    expect((scenes[0]?.from ?? 0) + (scenes[0]?.frames ?? 0)).toBe(scenes[1]?.from);
    // The first one waits for the first thing of the next, unless its title is there before.
    expect(scenes[1]?.from).toBe(frameOf(17));
    const titled = scene({ at: 16, until: 20, title: "Y", items: [item(17, "A")] });
    expect(placed(scene(), titled).scenes[1]?.from).toBe(frameOf(16));
  });

  it("leaves when the next scene is far", () => {
    expect(placed(scene(), scene({ at: 21, until: 25, items: [item(22, "A")] })).runs).toHaveLength(
      2,
    );
  });

  it("is all the way down in the middle and out at its last frame", () => {
    const runs = [{ from: 100, frames: 60 }];
    expect(panelDown(runs, 99)).toBe(0);
    expect(panelDown(runs, 130)).toBe(1);
    expect(panelDown(runs, 159)).toBe(0);
    expect(panelDown(runs, 160)).toBe(0);
  });

  it("puts the head over the edge when it is cut out, and under it when not, without black", () => {
    const face = { x: 0.5, y: 0.38, h: 0.17 };
    const top = (cutOut: boolean) => {
      const { y, zoom } = panelPlace(face, cutOut);
      expect(y).toBeLessThanOrEqual(PANEL_HEIGHT);
      expect(y + zoom).toBeGreaterThanOrEqual(1);
      return y + (face.y - face.h * 0.85) * zoom;
    };
    expect(top(true)).toBeLessThan(PANEL_HEIGHT);
    expect(top(false)).toBeGreaterThan(PANEL_HEIGHT);
  });
});

describe("what the composition gets", () => {
  it("draws nothing else while the panel is down", () => {
    const made = props({
      hook: "Mi editor",
      hookUntil: 9,
      big: [{ at: 10, text: "filtros" }],
      signs: [{ at: 7, text: "1. Subtitulos" }],
      effects: [{ at: 13, kind: "punch", why: "" }],
      camera: [
        { at: 9, zoom: 1.3, arrive: "cut", until: null, point: null, feel: "still", why: "" },
      ],
    });
    const run = made.panel?.runs[0];
    expect(run).toBeDefined();
    expect(made.hook?.frames).toBe(run?.from);
    expect(made.behind).toEqual([]);
    expect(made.signs).toEqual([]);
    expect(made.accents).toEqual([]);
  });

  it("hides the captions where the scene says it, unless told not to", () => {
    const hidden = (made: ReturnType<typeof props>) =>
      made.captions.words.filter((w) => w.hidden).length;
    expect(hidden(props())).toBeGreaterThan(5);
    expect(hidden(props({ panel: panel(scene({ captions: true })) }))).toBe(0);
  });

  it("brings the captions back while nothing new comes in", () => {
    const alone = scene({ until: 20, items: [item(7, "Subtitulos")] });
    const words = props({ panel: panel(alone) }).captions.words;
    const hidden = (n: number) =>
      words.find((w) => Math.round(w.start * 30) === frameOf(n))?.hidden;
    expect(hidden(8)).toBe(true);
    expect(hidden(16)).toBeFalsy();
  });

  it("has no panel in a horizontal video", () => {
    expect(props({}, "16x9").panel).toBeNull();
  });

  it("ends over the person without a second more, or on the card as before", () => {
    const talk = cameraVideoFrames(props());
    const over = props({ closing: "Seguime", closingOver: true });
    expect(cameraVideoFrames(over)).toBe(talk);
    expect((over.closing?.from ?? 0) + (over.closing?.frames ?? 0)).toBe(talk);
    expect(over.sound.make.seconds).toBeCloseTo(talk / 30);
    expect(cameraVideoFrames(props({ closing: "Seguime" }))).toBe(talk + 81);
  });

  it("is looked at scene by scene in the check", () => {
    const shown = reviewFrames(props()).filter((f) => f.shows.includes("el panel"));
    expect(shown.map((f) => f.shows.includes("a medio"))).toEqual([true, false]);
  });
});

describe("what is said, done", () => {
  it("goes through the looks and comes back to the video's color", () => {
    const demos = [{ kind: "filters" as const, from: 10, frames: 30 }];
    const looks = [10, 20, 30].map((f) => JSON.stringify(colorOn(null, demos, f)));
    expect(new Set(looks).size).toBe(3);
    expect(colorOn(null, demos, 9)).toBeNull();
    expect(colorOn(null, demos, 40)).toBeNull();
  });

  it("turns the light off and on", () => {
    const demos = [{ kind: "light" as const, from: 0, frames: 60 }];
    const light = (f: number) => colorOn(null, demos, f)?.light ?? 0;
    expect(light(15)).toBeLessThan(-20);
    expect(light(45)).toBeGreaterThan(5);
    expect(Math.abs(light(59))).toBeLessThanOrEqual(2);
  });
});

describe("the AI's panel", () => {
  const problems = (over: Partial<PanelScene>, given = "") =>
    checkPanel(panel(scene(over)), said, pieces, given).map((p) => p.message);

  it("takes a good one", () => {
    expect(problems({})).toEqual([]);
  });
  it("refuses what nobody said, unless the client wrote it", () => {
    const items = [item(7, "Descuentos")];
    expect(problems({ items })[0]).toContain("Descuentos");
    expect(problems({ items }, "hay descuentos")).toEqual([]);
  });
  it("refuses a number nobody gave", () => {
    expect(problems({ items: [item(7, "50 filtros")] })[0]).toContain("50");
  });
  it("refuses something out of its scene, and a picture that is not there", () => {
    expect(problems({ items: [item(20, "Solo")] })[0]).toContain("fuera de la escena");
    expect(problems({ kind: "show", items: [item(7, "")] })[0]).toContain("catálogo");
  });
  it("leaves only the bad scene out", () => {
    const good = scene();
    const bad = scene({ at: 16, until: 20, items: [item(17, "Cohete")] });
    const cut = plan({ panel: panel(good, bad) });
    const kept = withoutBadParts(cut, [{ message: "", cover: null, scene: 1 }]);
    expect(kept?.panel?.scenes).toEqual([good]);
  });
  it("takes out what would be under it, and keeps the rest", () => {
    const cut = clearUnderPanel(
      plan({
        big: [
          { at: 4, text: "editor" },
          { at: 10, text: "filtros" },
        ],
      }),
    );
    expect(cut.big?.map((b) => b.at)).toEqual([4]);
  });
  it("counts the loose effects", () => {
    const effects = [2, 4, 8, 20].map((at) => ({ at, kind: "shake" as const, why: "" }));
    expect(checkEffectsCount(plan({ effects }), said)).toHaveLength(2);
  });
});

describe("the panel by hand", () => {
  it("moves with everything on it, and never over another scene", () => {
    const cut = plan({
      panel: panel(scene(), scene({ at: 18, until: 22, items: [item(19, "Solo")] })),
    });
    const moved = moveItem(cut, said, { kind: "scene", at: 6 }, 8).panel?.scenes[0];
    expect(moved?.items.map((i) => i.at)).toEqual([9, 12, 15]);
    expect(moveItem(cut, said, { kind: "scene", at: 6 }, 14)).toBe(cut);
    expect(stretchItem(cut, { kind: "scene", at: 6 }, 19)).toBe(cut);
  });
  it("is added, changed and taken out", () => {
    const empty = plan({ panel: null });
    const added = addScene(empty, scene());
    expect(added.panel?.scenes).toHaveLength(1);
    expect(addScene(added, scene({ at: 8 }))).toBe(added);
    expect(setScene(added, 6, { title: "Mi editor" }).panel?.scenes[0]?.title).toBe("Mi editor");
    // A list needs two at least.
    expect(setScene(added, 6, { kind: "list", items: [item(7, "A")] }).panel?.scenes[0]).toEqual(
      scene(),
    );
    expect(removeItem(added, { kind: "scene", at: 6 }).panel?.scenes).toEqual([]);
    expect(addDemo(empty, { at: 10, until: 11, kind: "filters" }).demos).toHaveLength(1);
  });
  it("loses what goes out with its words", () => {
    const cut = setWordsKept(plan(), said, { first: 10, last: 10 }, false);
    expect(cut.ok && cut.plan.panel?.scenes[0]?.items.map((i) => i.at)).toEqual([7, 13]);
    const none = setWordsKept(plan(), said, { first: 6, last: 6 }, false);
    expect(none.ok && none.plan.panel?.scenes).toEqual([]);
  });
});

describe("a real picture where it is named (ADR 0054)", () => {
  const clip = { assetId: "f1", ref: "f1", seconds: null };
  const catalog = addToCatalog(null, clip, "El editor con los subtítulos puestos");
  const ask = { at: 10, until: 12, what: "Una captura del editor", frame: "window" as const };

  it("goes into the catalog as what it was asked for, once", () => {
    expect(catalog.moments[0]).toMatchObject({ id: "f1.1", clip: "f1" });
    expect(addToCatalog(catalog, clip, "Otra cosa")).toBe(catalog);
    const both = addToCatalog(catalog, { assetId: "v2", ref: "v2", seconds: 8 }, "Un video");
    expect(both.moments.map((m) => m.id)).toEqual(["f1.1", "v2.1"]);
  });

  it("makes room among what was on the panel, and is no longer asked for", () => {
    const cut = showPicture(plan({ asks: [ask] }), ask, catalog, "f1.1");
    const scenes = cut.panel?.scenes ?? [];
    expect(scenes.map((s) => [s.kind, s.at, s.until])).toEqual([
      ["cards", 6, 9],
      ["show", 10, 12],
      ["cards", 13, 13],
    ]);
    expect(scenes.map((s) => s.items.map((i) => i.at))).toEqual([[7], [10], [13]]);
    expect(scenes[1]?.items[0]?.photo?.moment).toBe("f1.1");
    expect(cut.asks).toEqual([]);
    expect(cameraPlanDocSchema.safeParse(cut).success).toBe(true);
  });

  it("changes nothing with a picture that is not there", () => {
    const cut = plan({ asks: [ask] });
    expect(showPicture(cut, ask, catalog, "f9.1")).toBe(cut);
    expect(dropAsk(cut, 10).asks).toEqual([]);
  });
});

describe("what comes in, on the word that names it (ADR 0054)", () => {
  const pieces = cutPieces(said, [{ first: 0, last }]);
  const placed = (...scenes: PanelScene[]) =>
    panelOnItsWords(panel(...scenes), said, pieces).scenes;

  it("moves what was early, and the scene waits if it has no title", () => {
    const early = scene({ at: 3, until: 11, items: [item(3, "Subtítulos"), item(8, "Filtros")] });
    expect(placed(early)).toMatchObject([{ at: 7, items: [{ at: 7 }, { at: 10 }] }]);
    expect(placed({ ...early, title: "Mi editor" })).toMatchObject([
      { at: 3, items: [{ at: 7 }, { at: 10 }] },
    ]);
  });

  it("leaves what is not said in the scene, or was already in its place", () => {
    const own = scene({ items: [item(7, "Textos"), item(10, "Filtros"), item(13, "Luz")] });
    expect(placed(own)).toEqual([own]);
    expect(placed(scene())).toEqual([scene()]);
  });

  it("joins cards left with no time to the next ones", () => {
    const short = scene({ at: 3, until: 7, items: [item(3, "Subtitulos")] });
    const next = scene({
      at: 10,
      until: 13,
      items: [item(10, "Filtros"), item(13, "Luminosidad")],
    });
    expect(placed(short, next)).toMatchObject([
      { at: 7, until: 13, items: [{ at: 7 }, { at: 10 }, { at: 13 }] },
    ]);
    expect(placed(short, { ...next, kind: "list" })).toHaveLength(2);
  });
});
