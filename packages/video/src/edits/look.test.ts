import { describe, expect, it } from "vitest";
import {
  DUCK_LEVEL,
  duckFactor,
  filterCss,
  NO_FILTER,
  sceneTails,
  sceneTransition,
  sceneVolume,
  speechWindows,
  TRANSITION_FRAMES,
} from "./look";
import type { EditPlanScene } from "./plan";

const scene = (over: Partial<EditPlanScene> = {}): EditPlanScene => ({
  asset: "v1",
  from: 0,
  seconds: 2,
  say: "",
  title: "",
  chips: [],
  keepSound: false,
  why: "",
  ...over,
});

describe("filterCss", () => {
  it("sin filtro o sin cambios, nada", () => {
    expect(filterCss(undefined)).toBe("");
    expect(filterCss(NO_FILTER)).toBe("");
  });

  it("el preset más los ajustes del operador", () => {
    expect(filterCss({ preset: "bw", brightness: 1.2, contrast: 1, saturation: 1 })).toBe(
      "grayscale(1) contrast(1.1) brightness(1.2)",
    );
    expect(filterCss({ preset: "none", brightness: 1, contrast: 0.8, saturation: 1.5 })).toBe(
      "contrast(0.8) saturate(1.5)",
    );
  });
});

describe("transiciones", () => {
  it("la primera escena entra con corte; sin elegir, el destello de siempre", () => {
    expect(sceneTransition(scene({ transition: "fade" }), 0)).toBe("cut");
    expect(sceneTransition(scene(), 1)).toBe("flash");
    expect(sceneTransition(scene({ transition: "slide" }), 2)).toBe("slide");
  });

  it("la escena anterior sigue debajo solo si la que entra lo necesita", () => {
    const plan = {
      scenes: [
        scene(),
        scene({ transition: "fade" }),
        scene({ transition: "cut" }),
        scene({ transition: "zoom" }),
      ],
    };
    expect(sceneTails(plan)).toEqual([TRANSITION_FRAMES, 0, TRANSITION_FRAMES, 0]);
  });
});

describe("la música baja cuando habla la voz", () => {
  const plan = {
    scenes: [scene({ say: "Hola" }), scene({ say: "che" }), scene(), scene({ say: "Chau" })],
  };

  it("une las escenas seguidas con relato", () => {
    expect(speechWindows(plan)).toEqual([
      [0, 120],
      [180, 240],
    ]);
  });

  it("con una rampa antes y después", () => {
    const windows = speechWindows(plan);
    expect(duckFactor(windows, 60)).toBe(DUCK_LEVEL);
    expect(duckFactor(windows, 150)).toBe(1);
    expect(duckFactor(windows, 125)).toBeCloseTo(1 - (1 - DUCK_LEVEL) * 0.5);
    expect(duckFactor(windows, 175)).toBeCloseTo(1 - (1 - DUCK_LEVEL) * 0.5);
    expect(duckFactor([], 10)).toBe(1);
  });
});

describe("sceneVolume", () => {
  it("0,7 si no se eligió", () => {
    expect(sceneVolume({})).toBe(0.7);
    expect(sceneVolume({ volume: 0.2 })).toBe(0.2);
  });
});
