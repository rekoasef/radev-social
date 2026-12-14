import { describe, expect, it } from "vitest";
import {
  checkSimilarity,
  jaccard,
  recentPackagesOrder,
  recentScriptsOrder,
  SIMILARITY_WINDOW,
  sameStart,
  shapeWords,
  titleShape,
  type VideoFingerprint,
  videoFingerprint,
  whyAlike,
} from "../src";
import { monaScript as mona, monaCandidates } from "./fixtures";

const fp = (over: Partial<VideoFingerprint> & { id: string }): VideoFingerprint => ({
  title: "Un título cualquiera sobre algo",
  images: [],
  ...over,
});

describe("shapeWords / sameStart / jaccard", () => {
  it("ignores case, accents and signs, and every number is the same shape", () => {
    expect(shapeWords("¡El 24 de noviembre de 1971, Ñandú!")).toEqual([
      "el",
      "#",
      "de",
      "#",
      "de",
      "#",
      "nandu",
    ]);
  });

  it("says how both texts start when they start the same way", () => {
    expect(sameStart("El misterio de Anticitera", "El misterio del Mary Celeste", 3)).toBeNull();
    expect(sameStart("El misterio de Anticitera", "el Misterio de la Mona Lisa", 3)).toBe(
      "El misterio de",
    );
    // Another date is the same opening.
    expect(sameStart("El 17 de mayo de 1901", "El 4 de diciembre de 1872", 4)).toBe(
      "El 17 de mayo",
    );
    expect(sameStart("El 24 de noviembre de 1971", "El 3 de noviembre de 1957", 4)).toBe(
      "El 24 de noviembre",
    );
    expect(sameStart("Corto", "Corto también", 3)).toBeNull();
  });

  it("counts the words that carry meaning, not articles or numbers", () => {
    expect(jaccard("La caja negra del vuelo 19", "El vuelo 19 y su caja negra")).toBe(1);
    expect(jaccard("La Mona Lisa robada", "El hombre que cayó del cielo")).toBe(0);
    // Too few words to say.
    expect(jaccard("Cooper", "Cooper")).toBe(0);
  });
});

describe("videoFingerprint", () => {
  it("takes the published title, the first and last lines, the form and the Commons pages", () => {
    const monaScript = mona();
    const pages = Object.fromEntries(monaCandidates().map((c) => [c.id, c.page]));
    const script = { ...monaScript, form: "misterio" as const };
    const f = videoFingerprint({
      id: "v1",
      title: "Título del guion",
      topic: "El robo",
      script,
      publication: {
        title: "Publicado",
        hook: "Un gancho",
        thumbnail: { kicker: "1911", lines: ["La robaron", "a plena luz"], accent: "robo" },
      },
      imagePages: pages,
    });
    expect(f.title).toBe("Publicado");
    expect(f.form).toBe("misterio");
    expect(f.opening).toBe(monaScript.scenes[0]?.narration);
    expect(f.closing).toBe(monaScript.scenes.at(-1)?.narration);
    expect(f.thumbnail).toBe("La robaron a plena luz");
    expect(f.kicker).toBe("1911");
    expect(f.hook).toBe("Un gancho");
    const used = new Set(monaScript.scenes.map((s) => pages[s.image]));
    expect(new Set(f.images)).toEqual(used);
  });

  it("gives what it can from a missing or broken document", () => {
    const f = videoFingerprint({
      id: "v2",
      title: null,
      topic: "Tema",
      script: { nada: 1 },
      publication: null,
      imagePages: null,
    });
    expect(f).toEqual({ id: "v2", title: "Tema", images: [] });
  });

  it("leaves out recreations: they have no Commons page", () => {
    const f = videoFingerprint({
      id: "v3",
      title: "T",
      topic: "T",
      script: { title: "T", scenes: [{ narration: "Una escena larga.", image: "i09" }] },
      publication: null,
      imagePages: {},
    });
    expect(f.images).toEqual([]);
  });
});

describe("whyAlike", () => {
  it("says nothing of two different videos", () => {
    const a = fp({
      id: "a",
      title: "El hombre que saltó de un avión con 200.000 dólares",
      opening: "Nadie sabe su nombre verdadero.",
      closing: "¿Vos creés que sobrevivió al salto?",
      form: "misterio",
    });
    const b = fp({
      id: "b",
      title: "Cómo robaron la Mona Lisa del Louvre",
      opening: "Un lunes de agosto, el museo estaba cerrado.",
      closing: "¿Qué otra obra te imaginás robada así?",
      form: "cronologia",
    });
    expect(whyAlike(a, b)).toEqual([]);
  });

  it("marks the title start, the thumbnail, the opening and the closing", () => {
    const a = fp({
      id: "a",
      title: "El misterio de la caja de Anticitera",
      thumbnail: "2000 AÑOS la máquina imposible",
      opening: "El 17 de mayo de 1901, unos buzos griegos",
      closing: "¿Vos a quién le apostás: a los griegos o a la casualidad?",
    });
    const b = fp({
      id: "b",
      title: "El misterio de Mary Celeste",
      thumbnail: "la máquina imposible 1872",
      opening: "El 4 de diciembre de 1872, un barco inglés",
      closing: "¿Vos a quién le apostás: al mar o a los piratas?",
    });
    expect(whyAlike(a, b)).toEqual([
      "el título empieza igual («El misterio de…»)",
      "la miniatura dice casi lo mismo",
      "arranca igual («El 17 de mayo…»)",
      "cierra igual («¿Vos a quién le…»)",
    ]);
  });

  it("marks the same form told with the same scenes, and shared images", () => {
    const beats = ["gancho", "pregunta", "hecho", "hecho", "cierre"] as const;
    const a = fp({ id: "a", form: "cronologia", beats: [...beats], images: ["p1", "p2", "p3"] });
    const b = fp({
      id: "b",
      title: "Otro título muy distinto de verdad",
      form: "cronologia",
      beats: [...beats],
      images: ["p3", "p2", "p1", "p9"],
    });
    expect(whyAlike(a, b)).toEqual([
      "misma forma (Cronología) con las mismas escenas en el mismo orden",
      "repite 3 imágenes",
    ]);
    // Same form with other scenes: the rotation's business, not a notice.
    expect(whyAlike(a, { ...b, beats: [...beats, "hecho"], images: [] })).toEqual([]);
  });
});

describe("checkSimilarity", () => {
  it("lists the alike videos, most recent first, within the window", () => {
    const current = fp({ id: "c", title: "El caso del hombre del Somerton" });
    const recent = Array.from({ length: SIMILARITY_WINDOW + 2 }, (_, i) =>
      fp({ id: `r${i}`, title: `El caso del número ${i}` }),
    );
    const report = checkSimilarity(current, [current, ...recent]);
    expect(report.videos.map((v) => v.id)).toEqual(
      recent.slice(0, SIMILARITY_WINDOW).map((v) => v.id),
    );
    expect(report.videos[0]?.reasons).toEqual(["el título empieza igual («El caso del…»)"]);
  });

  it("says when most of the channel is told in one form", () => {
    const current = fp({ id: "c", form: "cronologia" });
    const recent = [
      fp({ id: "1", title: "Primero distinto del todo", form: "misterio" }),
      fp({ id: "2", title: "Segundo nada que ver", form: "contraste" }),
      fp({ id: "3", title: "Tercero otro tema", form: "cronologia" }),
      fp({ id: "4", title: "Cuarto también aparte", form: "cronologia" }),
    ];
    expect(checkSimilarity(current, recent).channel).toEqual([
      "3 de los últimos 5 videos son Cronología: el canal cuenta casi siempre igual.",
    ]);
    expect(checkSimilarity({ ...current, form: "misterio" }, recent).channel).toEqual([]);
  });

  it("says when most thumbnails carry the same label and most titles the same shape", () => {
    // As the first eight real videos were (2026-12-10).
    const titles = [
      "Hinterkaifeck, 1922: seis muertos y un asesino",
      "El robo del museo Gardner: la noche que engañó a Boston",
      "Vasa: el buque que se hundió a los 20 minutos",
      "La tarde en que Carter miró dentro de la tumba",
    ];
    const [first, ...rest] = titles.map((title, i) =>
      fp({ id: `${i}`, title, kicker: i === 3 ? "1922" : "Caso real" }),
    );
    if (!first) throw new Error("sin videos");
    expect(checkSimilarity(first, rest).channel).toEqual([
      "3 de las últimas 4 miniaturas llevan la misma etiqueta («Caso real»).",
      "3 de los últimos 4 títulos tienen la misma forma («Nombre: frase»).",
    ]);
  });

  it("titleShape tells a «Nombre: frase» and a question, and nothing else", () => {
    expect(titleShape({ title: "D.B. Cooper: el secuestro de 1971" })).toBe("«Nombre: frase»");
    expect(titleShape({ title: "¿Quién robó la Mona Lisa?" })).toBe("una pregunta");
    expect(titleShape({ title: "La tarde en que Carter miró dentro" })).toBeUndefined();
  });
});

describe("what the offices are told", () => {
  const recent = [
    fp({
      id: "1",
      title: "El misterio de Anticitera",
      opening: "En 1901, unos buzos encontraron algo.",
      closing: "¿Vos a quién le apostás?",
      thumbnail: "2000 AÑOS máquina",
      hook: "Un aparato que no debería existir.",
    }),
  ];

  it("gives the Script office the latest titles, openings and closings", () => {
    const order = recentScriptsOrder(recent);
    expect(order).toContain("«El misterio de Anticitera»");
    expect(order).toContain("arranca: «En 1901, unos buzos encontraron algo.»");
    expect(order).toContain("cierra: «¿Vos a quién le apostás?»");
    expect(order).not.toContain("miniatura");
  });

  it("gives the Publication office the latest titles, thumbnails and hooks", () => {
    const order = recentPackagesOrder(recent);
    expect(order).toContain("miniatura: «2000 AÑOS máquina»");
    expect(order).toContain("gancho: «Un aparato que no debería existir.»");
  });

  it("says nothing on the channel's first video", () => {
    expect(recentScriptsOrder([])).toBe("");
    expect(recentPackagesOrder([])).toBe("");
  });
});
