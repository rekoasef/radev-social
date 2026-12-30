import { describe, expect, it } from "vitest";
import {
  brandLookSchema,
  type CameraLook,
  type CameraLookAnswer,
  cameraLookOf,
  chooseLook,
  describeLook,
  lookJson,
  lookOffer,
} from "./look";

const look = (over: Partial<CameraLook> = {}): CameraLook => ({
  style: "lively",
  type: "impact",
  motion: "jump",
  kit: "classic",
  transition: "zoom",
  movement: "none",
  track: "groove",
  ...over,
});
const answer = (over: Partial<CameraLookAnswer> = {}): CameraLookAnswer => ({
  ...look(),
  asked: false,
  why: "Es un consejo rápido.",
  ...over,
});

describe("lookOffer", () => {
  it("offers the whole library to the first video, except the brand's own type", () => {
    const { fresh } = lookOffer([]);
    expect(fresh.style).toHaveLength(3);
    expect(fresh.type).toHaveLength(11);
    expect(fresh.type).not.toContain("brand");
  });

  it("leaves out what the last two videos used, and what older ones used comes back", () => {
    const { fresh } = lookOffer([
      look(),
      look({ type: "poster", motion: "letters" }),
      look({ type: "street" }),
    ]);
    expect(fresh.type).not.toContain("impact");
    expect(fresh.type).not.toContain("poster");
    expect(fresh.type).toContain("street");
    expect(fresh.motion).toEqual([
      "typewriter",
      "underline",
      "highlight",
      "focus",
      "slam",
      "curtain",
      "decode",
    ]);
  });

  it("with three options, only the last video's goes out: there is always something to choose", () => {
    const { fresh } = lookOffer([look(), look({ style: "sober", kit: "film" })]);
    expect(fresh.style).toEqual(["energetic", "sober"]);
    expect(fresh.kit).toEqual(["film", "digital"]);
  });
});

describe("chooseLook", () => {
  it("takes the AI's look and its reason when all of it can be", () => {
    expect(chooseLook(answer({ type: "poster" }), lookOffer([]))).toEqual({
      ...look({ type: "poster" }),
      why: "Es un consejo rápido.",
    });
  });

  it("replaces what was used lately or does not exist, without the AI's reason", () => {
    const offer = lookOffer([look()]);
    const chosen = chooseLook(answer({ style: "energetic", type: "made-up" }), offer);
    expect(chosen).toEqual({
      style: "energetic",
      type: "editorial",
      motion: "letters",
      kit: "film",
      transition: "sweep",
      movement: "none",
      track: "house",
      why: null,
    });
  });

  it("without an answer, still gives a look", () => {
    expect(chooseLook(null, lookOffer([look()]))).toMatchObject({ style: "energetic", why: null });
  });

  it("what the operator or a guide asked for can repeat", () => {
    const sober = look({ style: "sober", type: "elegant", transition: "blur" });
    const asked = answer({ ...sober, asked: true, why: "Lo pediste sobrio." });
    expect(chooseLook(asked, lookOffer([sober]))).toEqual({ ...sober, why: "Lo pediste sobrio." });
  });

  it("does not put together what clashes, not even when asked", () => {
    for (const asked of [true, false]) {
      const chosen = chooseLook(
        answer({ style: "sober", type: "street", kit: "digital", asked }),
        lookOffer([]),
      );
      expect(chosen.style).toBe("sober");
      expect(chosen.type).not.toBe("street");
      expect(chosen.kit).not.toBe("digital");
    }
  });

  it("the broken signal, only with the digital sounds and never in a sober video", () => {
    const glitch = (over: Partial<CameraLook>) =>
      chooseLook(answer({ transition: "glitch", ...over }), lookOffer([])).transition;
    expect(glitch({ kit: "digital" })).toBe("glitch");
    expect(glitch({ kit: "film" })).not.toBe("glitch");
    expect(["sweep", "blur", "band"]).toContain(glitch({ style: "sober" }));
  });

  it("words that crash in ask for energy, and letters that change, for the digital sounds", () => {
    const motion = (over: Partial<CameraLook>) => chooseLook(answer(over), lookOffer([]));
    expect(motion({ style: "energetic", motion: "slam" }).motion).toBe("slam");
    expect(motion({ style: "lively", motion: "slam" }).motion).not.toBe("slam");
    expect(motion({ motion: "decode", kit: "digital" })).toMatchObject({
      motion: "decode",
      kit: "digital",
    });
    // The motion is chosen first: the sounds are the ones that change.
    expect(motion({ motion: "decode", kit: "film" }).kit).toBe("digital");
    expect(motion({ style: "sober", motion: "decode" }).motion).not.toBe("decode");
    expect(motion({ style: "sober", type: "comic" }).type).not.toBe("comic");
  });

  it("the music goes with the style of the camera", () => {
    const track = (style: CameraLook["style"], wanted: CameraLook["track"]) =>
      chooseLook(answer({ style, track: wanted }), lookOffer([])).track;
    expect(track("energetic", "house")).toBe("house");
    expect(track("sober", "calm")).toBe("calm");
    expect(["house", "trap"]).not.toContain(track("sober", "trap"));
    expect(track("energetic", "calm")).not.toBe("calm");
  });

  it("does not choose how the camera moves: that is decided moment by moment (ADR 0053)", () => {
    expect(chooseLook(answer(), lookOffer([])).movement).toBe("none");
    expect(lookJson(lookOffer([]))).not.toContain("movement");
  });

  it("the types the brand fixed stay, whatever the AI says", () => {
    const offer = lookOffer([look({ type: "brand" })], "brand");
    const chosen = chooseLook(
      answer({
        style: "sober",
        type: "poster",
        kit: "film",
        motion: "letters",
        transition: "band",
        track: "calm",
      }),
      offer,
    );
    expect(chosen).toMatchObject({ type: "brand", why: "Es un consejo rápido." });
  });

  it("from any two last videos and any answer, never a clash nor a repeat of the last one", () => {
    const all = lookOffer([]).fresh;
    const looks = all.style.flatMap((style) =>
      all.type.flatMap((type) => all.kit.map((kit) => look({ style, type, kit }))),
    );
    for (const last of looks) {
      const offer = lookOffer([last]);
      for (const wanted of looks) {
        const { style, type, kit } = chooseLook(answer(wanted), offer);
        expect(style).not.toBe(last.style);
        expect(type).not.toBe(last.type);
        expect(style === "sober" && (kit === "digital" || type === "street")).toBe(false);
      }
    }
  });
});

describe("what the AI reads", () => {
  it("marks what was used lately, and says when the types are the brand's", () => {
    const seen = JSON.parse(lookJson(lookOffer([look()], "poster")));
    expect(seen.style[0]).toMatchObject({ id: "lively", usadoHacePoco: true });
    expect(seen.style[1]).not.toHaveProperty("usadoHacePoco");
    expect(seen.type).toMatchObject([{ id: "poster", fijoDeLaMarca: true }]);
  });

  it("a cut from before counts as what it looks like", () => {
    expect(cameraLookOf({})).toEqual(look({ type: "brand", transition: "none", movement: "none" }));
    expect(cameraLookOf({ style: "sober", sound: { kit: "film" } })).toMatchObject({
      style: "sober",
      kit: "film",
    });
  });
});

describe("the look a brand fixed (ADR 0054)", () => {
  const fixed = look({ type: "brand", transition: "none", motion: "decode" });
  const offer = { ...lookOffer([look()]), fixed };

  it("wins over what the AI says and over what was used lately", () => {
    expect(chooseLook(answer({ type: "poster", asked: true }), offer)).toEqual({
      ...fixed,
      why: "Es el estilo fijo de la marca.",
    });
    expect(chooseLook(null, offer).type).toBe("brand");
  });

  it("is all the AI is shown", () => {
    const shown = JSON.parse(lookJson(offer)) as Record<string, { id: string }[]>;
    expect(Object.values(shown).map((options) => options.map((o) => o.id))).toEqual([
      ["lively"],
      ["brand"],
      ["decode"],
      ["classic"],
      ["none"],
      ["groove"],
    ]);
  });

  it("is kept as it is and said in words", () => {
    expect(brandLookSchema.parse(fixed)).toEqual(fixed);
    expect(describeLook(fixed)).toContain("corte seco");
    expect(describeLook(look())).toContain("transición");
  });
});
