import { describe, expect, it } from "vitest";
import {
  CAMERA_MAX_RETURNS,
  type CameraReviewDoc,
  cameraReviewCorrection,
  problemsToCorrect,
  type ReviewProblem,
  reviewFrameName,
  reviewFrames,
  reviewRound,
  reviewVerdict,
  soundProblems,
} from "./review";
import { CAMERA_TRANSITION_FRAMES } from "./transitions";

const problem = (over: Partial<ReviewProblem> = {}): ReviewProblem => ({
  office: "image",
  second: 12,
  what: "El cartel tapa la boca.",
  fix: "Sacá ese cartel.",
  serious: true,
  ...over,
});
const review = (over: Partial<CameraReviewDoc> = {}): CameraReviewDoc => ({
  planVersion: 1,
  round: 1,
  done: ["image", "sound"],
  problems: [problem()],
  verdict: "back",
  ...over,
});

describe("the verdict of the review (ADR 0051)", () => {
  it("sends back what is serious, and only a limited number of times", () => {
    expect(reviewVerdict([], 1)).toBe("pass");
    expect(reviewVerdict([problem({ serious: false })], 1)).toBe("pass");
    expect(reviewVerdict([problem()], 1)).toBe("back");
    expect(reviewVerdict([problem()], CAMERA_MAX_RETURNS)).toBe("back");
    expect(reviewVerdict([problem()], CAMERA_MAX_RETURNS + 1)).toBe("pass");
  });

  it("counts the rounds of one cut, and starts again with another request", () => {
    expect(reviewRound(null, 1)).toBe(1);
    expect(reviewRound(review(), 2)).toBe(2);
    expect(reviewRound(review({ verdict: "pass" }), 2)).toBe(1);
    // The operator saved in between: it is another cut.
    expect(reviewRound(review(), 4)).toBe(1);
  });

  it("gives the cut only the serious problems, of its own version", () => {
    const doc = review({ problems: [problem(), problem({ serious: false, what: "Menor." })] });
    expect(problemsToCorrect(doc, 1)).toHaveLength(1);
    expect(problemsToCorrect(doc, 2)).toEqual([]);
    expect(problemsToCorrect(review({ verdict: "pass" }), 1)).toEqual([]);
    const text = cameraReviewCorrection([problem(), problem({ second: null })]);
    expect(text).toContain("- En 0:12: El cartel tapa la boca. → Sacá ese cartel.");
    expect(text).toContain("- En todo el video:");
  });
});

const pieces = [0, 1, 2].map((i) => ({ from: i * 90, frames: 90, source: i * 200, person: 0 }));
const video = {
  pieces,
  covers: [],
  hook: { text: "Mirá esto", frames: 60 },
  behind: [],
  signs: [{ text: "Uno", from: 100, frames: 50, top: 0.2 }],
  steps: null,
  compare: null,
  sideLogo: null,
  closing: { from: 270, frames: 81, text: "Para siempre", logo: null },
};

describe("the frames the image office looks at", () => {
  it("takes every text once it is in, both sides of each cut and the end card, in order", () => {
    const frames = reviewFrames(video);
    expect(frames.map((f) => f.frame)).toEqual([36, 89, 90, 130, 179, 180, 319]);
    expect(reviewFrameName(frames[0] ?? { frame: 0, shows: "" })).toBe(
      "segundo 1.2 · el texto del comienzo «Mirá esto»",
    );
  });

  it("never looks at a transition halfway: it looks broken and it is not", () => {
    const cut = video.pieces[1]?.from ?? 0;
    const frames = reviewFrames(
      { ...video, transitions: [{ at: cut, kind: "band" }] } as never,
      99,
    );
    const { before, after } = CAMERA_TRANSITION_FRAMES.band;
    const cuts = frames.filter((f) => f.shows.includes("corte"));
    expect(cuts.length).toBeGreaterThan(0);
    for (const { frame } of cuts) {
      expect(frame < cut - before || frame > cut + after).toBe(true);
    }
  });

  it("keeps the texts when there are too many", () => {
    const shows = reviewFrames(video, 3).map((f) => f.shows);
    expect(shows).toEqual([
      "el texto del comienzo «Mirá esto»",
      "el cartel «Uno»",
      "la placa final",
    ]);
  });
});

describe("what the code measures in the sound", () => {
  const words = pieces.flatMap((piece, p) =>
    ["esto", "que", "vas", "tirar"].map((word, i) => ({
      id: p * 4 + i,
      word: `${word}${p}`,
      start: piece.from / 30 + 0.2 + i * 0.6,
      end: piece.from / 30 + 0.7 + i * 0.6,
      strong: false,
      part: 0,
    })),
  );
  const props = { ...video, captions: { settings: {} as never, words } };
  const fine = { loudness: -14, peak: -1, heard: words };

  it("finds nothing in a good one", () => {
    expect(soundProblems(props, fine)).toEqual([]);
    // Without Whisper, the rest is still measured, and it says so.
    const deaf = soundProblems(props, { ...fine, heard: null });
    expect(deaf).toHaveLength(1);
    expect(deaf[0]).toMatchObject({ second: null, serious: false });
  });

  it("says where a hole is", () => {
    // Nobody says anything in the middle piece after its first word.
    const holes = words.filter((w) => ![5, 6, 7].includes(w.id));
    const found = soundProblems(
      { ...props, captions: { ...props.captions, words: holes } },
      { ...fine, heard: holes },
    );
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({ second: 3.7, serious: true });
    expect(found[0]?.what).toContain("2,5 segundos");
  });

  it("finds the words a cut ate, not one word Whisper wrote differently", () => {
    const without = (...ids: number[]) => words.filter((w) => !ids.includes(w.id));
    expect(soundProblems(props, { ...fine, heard: without(4) })).toEqual([]);
    const found = soundProblems(props, { ...fine, heard: without(6, 7) });
    expect(found).toHaveLength(1);
    expect(found[0]?.what).toContain("«vas1 tirar1»");
  });

  it("only tells about the volume: the cut cannot change it", () => {
    const found = soundProblems(props, { ...fine, loudness: -19, peak: 0 });
    expect(found.map((p) => p.serious)).toEqual([false, false]);
  });
});
