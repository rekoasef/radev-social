import type { EditFormat } from "@radev/core";
import { describe, expect, it } from "vitest";
import type { Transcript } from "../transcript";
import { removeCovers, setCover, setCoverSplit, setMark } from "./edit";
import {
  type CameraCatalog,
  type CameraPlanAnswer,
  cameraPlanDoc,
  cameraPlanDocSchema,
} from "./plan";
import { cameraPlanJson } from "./prompts";
import { cameraVideoProps } from "./props";
import { SPLIT, splitMove, splitZoom } from "./split";

const said: Transcript = {
  seconds: 14,
  phrases: [0, 1].map((p) => ({
    start: 1 + p * 6,
    end: 6 + p * 6,
    words: Array.from({ length: 10 }, (_, i) => ({
      id: p * 10 + i,
      word: `palabra${p * 10 + i}`,
      start: 1 + p * 6 + i / 2,
      end: 1.5 + p * 6 + i / 2,
    })),
  })),
};
const catalog: CameraCatalog = {
  clips: [{ assetId: "a2", ref: "v2", seconds: 8 }],
  moments: [
    {
      id: "v2.1",
      clip: "v2",
      from: 0,
      to: 7,
      shows: "Tela",
      goesWith: [],
      steady: true,
      focus: "sides",
    },
  ],
};
const cover = (first: number, last: number, split?: boolean) => ({
  first,
  last,
  moment: "v2.1",
  from: 0,
  link: "same" as const,
  why: "",
  ...(split === undefined ? {} : { split }),
});
const doc = (over: Partial<CameraPlanAnswer> = {}) =>
  cameraPlanDoc(
    {
      idea: "x",
      pieces: [0, 10].map((first) => ({ first, last: first + 9, why: "" })),
      covers: [cover(3, 5, true), cover(13, 15)],
      spelling: [],
      strong: [4, 14],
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
      music: { beatAt: 4, silence: null },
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
const build = (plan: ReturnType<typeof doc>, format: EditFormat = "9x16") => {
  const asset = (id: string, ref: string, size: { width: number; height: number }) => ({
    id,
    ref,
    kind: "video" as const,
    preparedFile: `edits/e1/prepared/${ref}.mp4`,
    ...size,
    seconds: 14,
    preparedAt: new Date(),
    problem: null,
  });
  const props = cameraVideoProps({
    edit: { id: "e1", format },
    plan,
    transcript: said,
    assets: [
      asset("rec", "v1", { width: 1080, height: 1920 }),
      asset("a2", "v2", { width: 1920, height: 1080 }),
    ],
    brand: { accent: null, font: null },
    brandLogo: null,
    copies: "render",
    base: "",
  });
  if (!props) throw new Error("no props");
  return props;
};

describe("the split screen (C8)", () => {
  it("is chosen take by take, and goes back to the AI the same way", () => {
    const plan = doc();
    expect(JSON.parse(cameraPlanJson(plan, catalog)).covers[0].split).toBe(true);
    const [split, whole] = build(plan).covers;
    // On its part a take fills it, does not cross the frame, and both sides of it are seen.
    expect(split).toMatchObject({ split: true, framing: "cover", x: 0.5, enter: "zoom" });
    expect(whole).toMatchObject({ split: false, framing: "fit", enter: "whip" });
  });

  it("leaves a cut made before as it was", () => {
    const covers = doc().covers.map(({ split: _split, ...c }) => c);
    const old = cameraPlanDocSchema.parse({ ...doc(), covers });
    expect(build(old).covers.map((c) => c.split)).toEqual([false, false]);
  });

  it("goes over all the frame when the recording does not fill it (standing, in a lying video)", () => {
    expect(build(doc(), "16x9").covers[0]?.split).toBe(false);
  });

  it("keeps the camera moving on the person, who is still seen", () => {
    const soft = (plan: ReturnType<typeof doc>) => build(plan).shots.filter((s) => s.soft).length;
    expect(soft(doc())).toBe(1);
    expect(soft(setCoverSplit(doc(), 4, false))).toBe(0);
  });

  it("is put and taken out by hand, and stays when the take is changed", () => {
    const plan = setCoverSplit(doc(), 14, true);
    expect(plan.covers.map((c) => c.split)).toEqual([true, true]);
    const changed = setCover(plan, catalog, { first: 13, last: 16 }, "v2.1");
    expect(changed.ok && changed.plan.covers[1]).toMatchObject({ last: 16, split: true });
    const bare = removeCovers(plan, { first: 0, last: 19 });
    const fresh = setCover(bare, catalog, { first: 3, last: 5 }, "v2.1");
    expect(fresh.ok && fresh.plan.covers[0]?.split).toBe(false);
    expect(setCoverSplit(plan, 8, true)).toBe(plan);
  });

  it("never goes with the circle: it is on the whole take", () => {
    expect(doc({ mark: { at: 4, what: "el logo" } }).covers[0]?.split).toBe(false);
    const marked = setMark(doc(), 4, "el logo");
    expect(marked.covers[0]?.split).toBe(false);
    expect(setCoverSplit(marked, 4, true)).toBe(marked);
  });

  it("fills the frame between the two parts, and shows a horizontal take whole", () => {
    for (const { take, person } of Object.values(SPLIT)) {
      expect(take.width * take.height + person.width * person.height).toBeCloseTo(1, 6);
    }
    const { take } = SPLIT["9x16"];
    expect((take.width * 1080) / (take.height * 1920)).toBeCloseTo(16 / 9, 6);
  });

  it("centers the face on its part, calmer, and never shows an edge", () => {
    for (const [format, frame] of [
      ["9x16", { width: 1080, height: 1920 }],
      ["16x9", { width: 1920, height: 1080 }],
    ] as const) {
      const { person } = SPLIT[format];
      for (const x of [0, 0.3, 0.5, 1]) {
        for (const y of [0, 0.3, 0.6, 1]) {
          for (const zoom of [1, 1.2]) {
            const move = splitMove({ x, y }, zoom, frame, person);
            expect(move.x).toBeLessThanOrEqual(0);
            expect(move.y).toBeLessThanOrEqual(0);
            expect(move.x + frame.width * zoom).toBeGreaterThanOrEqual(
              frame.width * person.width - 0.01,
            );
            expect(move.y + frame.height * zoom).toBeGreaterThanOrEqual(
              frame.height * person.height - 0.01,
            );
          }
        }
      }
    }
    const frame = { width: 1920, height: 1080 };
    const move = splitMove({ x: 0.5, y: 0.5 }, 1, frame, SPLIT["16x9"].person);
    expect(move.x + 0.5 * 1920).toBeCloseTo(480, 3);
    expect(splitZoom(1.75)).toBeCloseTo(1.15, 6);
    expect(splitZoom(0.9)).toBe(1);
  });
});
