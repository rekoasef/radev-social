import {
  EDIT_MAX_SECONDS,
  EDIT_MIN_SECONDS,
  type EditAssetKind,
  type EditVoiceSource,
  isSceneAssetKind,
} from "@radev/core";
import { z } from "zod";
import { colorSchema } from "../color";
import { narrationWords, numbersIn } from "../text";

// El plan de una edición con material propio (ADR 0037): qué toma va en cada escena, desde qué
// segundo, qué dice la voz y qué textos aparecen. La IA lo propone sin generar nada; el operador
// lo cambia o le da el OK. Sin I/O: guardarlo es de packages/db y medir los archivos, del worker.

/** Un texto en pantalla puesto a mano en el editor (o el título y los datos de la IA, convertidos). */
export const editTextSchema = z.object({
  id: z.string().min(1).max(40).optional(),
  text: z.string().min(1).max(80),
  /** Título: grande y blanco. Dato: píldora blanca. Cartel: caja del color de la marca. */
  style: z.enum(["title", "chip", "label"]),
  /** El centro del texto, de 0 a 1 sobre el ancho y el alto del cuadro. */
  x: z.number().min(0).max(1),
  y: z.number().min(0).max(1),
  /** Cuándo aparece, en segundos desde que empieza la escena. */
  from: z.number().min(0),
  /** Cuándo se va (segundos desde que empieza la escena); null: hasta el final de la escena. */
  until: z.number().min(0).nullable(),
});
export type EditText = z.infer<typeof editTextSchema>;
export type EditTextStyle = EditText["style"];

export const editPlanSceneSchema = z.object({
  /** Identificador fijo de la escena (lo pone el código): la sigue aunque cambie de lugar. */
  id: z.string().min(1).max(40).optional(),
  /** El nombre corto del archivo (`v2`, `f1`), nunca el nombre del archivo. */
  asset: z.string().min(1).max(12),
  /** Desde qué segundo de la toma (0 en una foto). */
  from: z.number().min(0),
  /** Lo que dura en el video. De la toma usa `seconds × speed`. */
  seconds: z.number().min(0.5).max(30),
  /** Velocidad de la toma: de 0,5× (lenta) a 2× (rápida). */
  speed: z.number().min(0.5).max(2).optional(),
  /** Por dónde se recorta la toma cuando llena el cuadro (0,5 y 0,5: el centro). */
  position: z.object({ x: z.number().min(0).max(1), y: z.number().min(0).max(1) }).optional(),
  /** `auto`: como decide `editFraming`. `cover`: llena el cuadro. `fit`: entera sobre fondo desenfocado. */
  framing: z.enum(["auto", "cover", "fit"]).optional(),
  /** Movimiento lento de la imagen: `auto` (suave, un poco más en fotos), acercar, alejar o quieta. */
  motion: z.enum(["auto", "in", "out", "none"]).optional(),
  /** Color de la escena: un preset más brillo, contraste y saturación (1 = sin cambio). */
  filter: z
    .object({
      preset: z.enum(["none", "warm", "cool", "vivid", "bw", "cinema"]),
      brightness: z.number().min(0.5).max(1.5),
      contrast: z.number().min(0.5).max(1.5),
      saturation: z.number().min(0).max(2),
    })
    .optional(),
  /** Cómo entra la escena: corte, destello (el de siempre), fundido, deslizar o zoom. */
  transition: z.enum(["cut", "flash", "fade", "slide", "zoom"]).optional(),
  /** Volumen del sonido original, si se escucha (0,7 si no se eligió). */
  volume: z.number().min(0).max(1).optional(),
  /** Lo que dice la voz en esta escena; vacío si no habla. */
  say: z.string().max(200),
  /** Texto grande en pantalla; vacío si no lleva. */
  title: z.string().max(60),
  /** Datos cortos del pedido que aparecen en pantalla ("2 habitaciones", "Pileta"). */
  chips: z.array(z.string().min(1).max(24)).max(4),
  /** Los textos puestos en el editor. Si está, reemplaza a `title` y `chips`. */
  texts: z.array(editTextSchema).max(8).optional(),
  /** Se escucha el sonido original de la toma. */
  keepSound: z.boolean(),
  /** Por qué esta toma: se la lee el operador. */
  why: z.string().max(240),
});
export type EditPlanScene = z.infer<typeof editPlanSceneSchema>;

export const editPlanSchema = z.object({
  /** La idea del video en pocas líneas, para el operador. */
  idea: z.string().min(1).max(400),
  scenes: z.array(editPlanSceneSchema).min(2).max(20),
  /** Placa final sobre la última escena (con el logo, si hay); null: sin placa. */
  end: z.object({ title: z.string().max(50), cta: z.string().max(40) }).nullable(),
  music: z.object({
    /** La música subida (`m1`); null: una generada por código. */
    asset: z.string().max(12).nullable(),
    volume: z.number().min(0).max(1),
  }),
  /**
   * La música baja sola cuando habla la voz (sí, si no se eligió) y el volumen de la voz (1, si no
   * se eligió).
   */
  audio: z.object({ duck: z.boolean(), voice: z.number().min(0).max(1).optional() }).optional(),
  /**
   * Subtítulos palabra por palabra (E6): se ven, a qué altura (el centro, de 0 a 1 sobre el alto) y
   * de qué tamaño. Sin elegir: se ven si hay voz, en el tercio de abajo y medianos.
   */
  captions: z
    .object({
      show: z.boolean(),
      y: z.number().min(0.05).max(0.95),
      size: z.enum(["small", "medium", "large"]),
    })
    .optional(),
  /** Lo que el pedido nombra y ninguna toma muestra. */
  missing: z.array(z.string().max(200)).max(8),
  /** El material que no usa y por qué. */
  discarded: z.array(z.string().max(200)).max(8),
  /** Lo que la IA necesita que el operador aclare. */
  questions: z.array(z.string().max(200)).max(5),
});
export type EditPlan = z.infer<typeof editPlanSchema>;

/** El documento `plan`: el plan más el pedido de cambio del operador que lo originó (si hubo). */
export const editPlanDocSchema = editPlanSchema.extend({
  request: z.string().max(2000).nullable(),
  /** El color del material (K1), elegido por el operador; sin elegir: como se filmó. */
  color: colorSchema.optional(),
});
export type EditPlanDoc = z.infer<typeof editPlanDocSchema>;

/** Lo que el código sabe de cada archivo subido, para controlar el plan. */
export type EditPlanAsset = {
  ref: string;
  kind: EditAssetKind;
  /** Duración medida al preparar; null en fotos o si todavía no se midió. */
  seconds: number | null;
};

export type EditPlanContext = {
  assets: readonly EditPlanAsset[];
  /** El pedido y los datos que cargó el operador: lo único de donde pueden salir números. */
  brief: string;
  facts: string;
  voice: EditVoiceSource;
};

/** Más que esto no entra en la voz (la prueba de la casa habló a ~2,5 palabras por segundo). */
const MAX_WORDS_PER_SECOND = 3.5;
/** Margen de redondeo al comparar con la duración de la toma. */
const END_TOLERANCE = 0.05;

/** Números escritos con letras que se comparan como cifras («dos habitaciones» = «2»). */
export const NUMBER_WORDS: Record<string, string> = {
  dos: "2",
  tres: "3",
  cuatro: "4",
  cinco: "5",
  seis: "6",
  siete: "7",
  ocho: "8",
  nueve: "9",
  diez: "10",
  once: "11",
  doce: "12",
  quince: "15",
  veinte: "20",
  treinta: "30",
  cuarenta: "40",
  cincuenta: "50",
  cien: "100",
  mil: "1000",
};

/** Las cifras de un texto, también las escritas con letras. */
export function figuresIn(text: string): string[] {
  const words = narrationWords(text)
    .map((word) => NUMBER_WORDS[word])
    .filter((n): n is string => n !== undefined);
  return [...numbersIn(text), ...words];
}

/** Lo que el público lee en una escena: los textos del editor o, si no hay, el título y los datos. */
export const sceneScreenTexts = (scene: EditPlanScene): string[] =>
  scene.texts?.length
    ? scene.texts.map((t) => t.text)
    : [scene.title, ...scene.chips].filter(Boolean);

const sceneTexts = (scene: EditPlanScene) => [scene.say, ...sceneScreenTexts(scene)];

/** Cuántos segundos de la toma usa una escena (lo que dura por su velocidad). */
export const sceneSpan = (scene: Pick<EditPlanScene, "seconds" | "speed">) =>
  scene.seconds * (scene.speed ?? 1);

/**
 * Errores del plan que el código puede ver (vacío = bien), en castellano y con el número de
 * escena: cada tramo existe dentro de su toma, el largo total está entre 10 y 90 s, el relato
 * entra en su escena y ningún número sale de otro lado que no sea lo que cargó el operador
 * (regla 9). Que la imagen acompañe lo que se dice lo controla la IA, no este código.
 */
export function checkEditPlan(plan: EditPlan, context: EditPlanContext): string[] {
  const errors: string[] = [];
  const assets = new Map(context.assets.map((asset) => [asset.ref, asset]));
  const known = new Set(figuresIn(`${context.brief}\n${context.facts}`));

  plan.scenes.forEach((scene, index) => {
    const at = `Escena ${index + 1}`;
    const asset = assets.get(scene.asset);
    if (!asset) {
      errors.push(`${at}: no hay ningún archivo «${scene.asset}».`);
    } else if (!isSceneAssetKind(asset.kind)) {
      errors.push(`${at}: «${scene.asset}» no es un video ni una foto.`);
    } else if (asset.kind === "photo" && scene.from !== 0) {
      errors.push(`${at}: «${scene.asset}» es una foto; empieza en el segundo 0.`);
    } else if (asset.kind === "video") {
      if (asset.seconds === null) {
        errors.push(`${at}: todavía no se midió cuánto dura «${scene.asset}».`);
      } else if (scene.from + sceneSpan(scene) > asset.seconds + END_TOLERANCE) {
        errors.push(
          `${at}: el tramo termina en el segundo ${fmt(scene.from + sceneSpan(scene))} y «${scene.asset}» dura ${fmt(asset.seconds)} s.`,
        );
      }
    }
    for (const text of scene.texts ?? []) {
      if (text.from >= scene.seconds) {
        errors.push(`${at}: el texto «${text.text}» aparece después de que termina la escena.`);
      } else if (text.until !== null && text.until <= text.from) {
        errors.push(`${at}: el texto «${text.text}» se va antes de aparecer.`);
      }
    }

    const words = narrationWords(scene.say).length;
    if (context.voice === "none" && words > 0) {
      errors.push(`${at}: el video va sin voz y la escena tiene relato.`);
    }
    if (context.voice === "uploaded" && words > 0) {
      errors.push(`${at}: la voz la grabó el cliente; la escena no lleva relato.`);
    }
    if (words > scene.seconds * MAX_WORDS_PER_SECOND) {
      errors.push(`${at}: el relato (${words} palabras) no entra en ${fmt(scene.seconds)} s.`);
    }
    const invented = sceneTexts(scene)
      .flatMap(figuresIn)
      .filter((n) => !known.has(n));
    if (invented.length > 0) {
      errors.push(`${at}: ${unknownNumbers(invented)}`);
    }
  });

  const total = plan.scenes.reduce((sum, scene) => sum + scene.seconds, 0);
  if (total < EDIT_MIN_SECONDS || total > EDIT_MAX_SECONDS) {
    errors.push(
      `El video dura ${fmt(total)} s: tiene que durar entre ${EDIT_MIN_SECONDS} y ${EDIT_MAX_SECONDS}.`,
    );
  }
  if (context.voice === "elevenlabs" && plan.scenes.every((s) => !narrationWords(s.say).length)) {
    errors.push("El video va con voz y ninguna escena tiene relato.");
  }
  if (plan.end) {
    // The end card goes over the last scene and hides its texts (EditVideo): what is in them is lost.
    const last = plan.scenes.at(-1);
    const hidden = last ? sceneScreenTexts(last).filter((text) => text.trim()) : [];
    if (hidden.length > 0) {
      errors.push(
        `Escena ${plan.scenes.length}: la placa final la tapa y no se lee ${hidden.map((t) => `«${t}»`).join(", ")}. Pasalo a otra escena o a la placa.`,
      );
    }
    const invented = [plan.end.title, plan.end.cta].flatMap(figuresIn).filter((n) => !known.has(n));
    if (invented.length > 0) errors.push(`Placa final: ${unknownNumbers(invented)}`);
  }
  if (plan.music.asset !== null && assets.get(plan.music.asset)?.kind !== "music") {
    errors.push(`La música «${plan.music.asset}» no es un archivo de música subido.`);
  }
  return errors;
}

const fmt = (seconds: number) => String(Math.round(seconds * 10) / 10).replace(".", ",");

const unknownNumbers = (numbers: readonly string[]) =>
  `${[...new Set(numbers)].join(", ")} no ${numbers.length === 1 ? "está" : "están"} en lo que cargaste.`;

/**
 * Si una corrección a mano obliga a hacer la voz de nuevo: cambió algún relato o su orden. Cambiar
 * la toma, el recorte, los textos en pantalla o la música solo pide renderizar otra vez.
 */
export function needsNewVoice(before: EditPlan, after: EditPlan): boolean {
  const said = (plan: EditPlan) =>
    plan.scenes.map((scene) => scene.say.trim()).filter((say) => say.length > 0);
  const a = said(before);
  const b = said(after);
  return a.length !== b.length || a.some((say, i) => say !== b[i]);
}
