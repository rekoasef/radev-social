// «Paquete para publicar» (ADR 0045): con qué se sube una edición aprobada. El título, la descripción
// y los hashtags (los escribe la IA, los controla el código, los cambia el operador) y la portada: un
// cuadro del video, sin subtítulos ni carteles, con el título encima. Sin I/O.
import type { EditFormat } from "@radev/core";
import { z } from "zod";
import { bigWidth } from "../camera/big";
import { cutPieces } from "../camera/cut";
import { cameraCaptionWords } from "../camera/edit";
import type { CameraPlanDoc } from "../camera/plan";
import type { CameraVideoProps } from "../camera/props";
import {
  type CameraType,
  type TypeBlock,
  type TypePair,
  typeBlock,
  typePair,
} from "../camera/type";
import type { EditVideoProps } from "../render/EditVideo";
import { balancedLines, splitTitle } from "../render/thumb-layout";
import type { EditTranscriptDoc } from "../transcript";
import { sceneTextsFor } from "./editor";
import { EDIT_FPS, EDIT_SIZE } from "./framing";
import { type EditPlan, figuresIn } from "./plan";
import { captionsOf, type EditVoiceTake } from "./voice";

/** YouTube admite 100; más de 70 se corta en casi todos lados. */
export const PUBLISH_TITLE_MAX = 70;
export const PUBLISH_DESCRIPTION_MAX = 900;
export const PUBLISH_HASHTAGS = { min: 3, max: 6 } as const;

const hashtagSchema = z.string().regex(/^#[\p{L}\p{N}_]{2,30}$/u);

/** Lo que contesta la IA. */
export const publishAnswerSchema = z.object({
  title: z.string().trim().min(8).max(PUBLISH_TITLE_MAX),
  description: z.string().trim().min(40).max(PUBLISH_DESCRIPTION_MAX),
  hashtags: z.array(hashtagSchema).min(PUBLISH_HASHTAGS.min).max(PUBLISH_HASHTAGS.max),
});
export type PublishText = z.infer<typeof publishAnswerSchema>;

/** Lo que guarda el operador a mano: puede dejarlo más corto o sin hashtags. */
export const publishTextSchema = z.object({
  title: z.string().trim().min(1).max(PUBLISH_TITLE_MAX),
  description: z.string().trim().max(PUBLISH_DESCRIPTION_MAX),
  hashtags: z.array(hashtagSchema).max(PUBLISH_HASHTAGS.max),
});

const publishCoverSchema = z.object({
  /** Relativo a la carpeta de la edición. */
  file: z.string().min(1),
  /** El momento del video. */
  second: z.number().min(0),
  /** El título que tiene dibujado. */
  title: z.string().min(1),
  /** La versión del corte de la que salió. */
  planVersion: z.number().int().min(1),
});

/** El documento `publish` de una edición (una versión por cambio). */
export const publishDocSchema = publishTextSchema.extend({
  /** La versión del corte para la que se escribió el texto. */
  planVersion: z.number().int().min(1),
  /** Lo que pidió el operador para esta versión (null: la primera o una escrita a mano). */
  request: z.string().nullable(),
  cover: publishCoverSchema.nullable(),
});
export type PublishDoc = z.infer<typeof publishDocSchema>;

/** Los hashtags como los escribe el operador: con o sin `#`, separados por espacios o comas. */
export function hashtagsFrom(text: string): string[] {
  const tags = text
    .split(/[\s,]+/)
    .map((tag) => tag.replace(/^#+/, ""))
    .filter(Boolean)
    .map((tag) => `#${tag}`);
  return [...new Set(tags)];
}

/** Todo junto, para pegar en la red y para el archivo del paquete. */
export const publishFullText = (text: PublishText) =>
  [text.title, text.description, text.hashtags.join(" ")].filter(Boolean).join("\n\n");

// ───────────── lo que dice el video ─────────────

/** Lo que quedó dicho en un video a cámara, un renglón por tramo del corte. */
export function cameraSpoken(
  plan: Pick<CameraPlanDoc, "pieces" | "spelling" | "strong">,
  transcript: EditTranscriptDoc,
): string {
  const lines: string[][] = plan.pieces.map(() => []);
  for (const word of cameraCaptionWords(plan, transcript, cutPieces(transcript, plan.pieces))) {
    lines[word.part]?.push(word.word);
  }
  return lines
    .map((words) => words.join(" "))
    .filter(Boolean)
    .join("\n");
}

/** Lo que dice y muestra un video por tomas: el relato, los textos y, si la subió, la voz oída. */
export function takesSpoken(
  plan: Pick<EditPlan, "scenes" | "end">,
  format: EditFormat,
  voice: EditVoiceTake | null,
): string {
  const heard =
    voice?.source === "uploaded"
      ? voice.parts.map((part) => part.words.map((w) => w.word).join(" "))
      : [];
  const scenes = plan.scenes.map((scene) => {
    const texts = sceneTextsFor(scene, format).map((t) => t.text);
    return [scene.say, texts.length > 0 ? `[en pantalla: ${texts.join(" · ")}]` : ""]
      .filter(Boolean)
      .join(" ");
  });
  const end = plan.end ? `[al final: ${plan.end.title} · ${plan.end.cta}]` : "";
  return [...heard, ...scenes, end].filter((line) => line.trim()).join("\n");
}

// ───────────── el texto ─────────────

/** Los números que puede decir el texto: los del video, el pedido, los datos y la marca (regla 9). */
export const publishKnownFigures = (sources: readonly (string | null)[]): string[] => [
  ...new Set(sources.flatMap((source) => (source ? figuresIn(source) : []))),
];

/** Lo que el código ve mal (vacío = bien), en castellano. */
export function checkPublishText(text: PublishText, known: readonly string[]): string[] {
  const allowed = new Set(known);
  const written = `${text.title}\n${text.description}\n${text.hashtags.join(" ")}`;
  const invented = [...new Set(figuresIn(written))].filter((n) => !allowed.has(n));
  const problems: string[] = [];
  if (invented.length > 0) {
    problems.push(
      `Dice ${invented.map((n) => `«${n}»`).join(", ")}, y no está en el video ni en los datos: sacalo o decilo sin ese número.`,
    );
  }
  if (/#[\p{L}\p{N}_]/u.test(`${text.title} ${text.description}`)) {
    problems.push("Hay hashtags en el título o la descripción: van solo en `hashtags`.");
  }
  return problems;
}

/** Las instrucciones de la IA (su CLAUDE.md). */
export const publishRules = () => `# Texto para publicar un video
Escribís el título, la descripción y los hashtags con los que se sube un video corto a TikTok, Instagram y YouTube. \`video.txt\` es lo que se dice y se lee en el video ya terminado; \`pedido.txt\`, de qué es; \`datos.txt\`, los datos del cliente. Si está \`marca.md\`, es la marca y cómo habla: seguila.

## Qué escribir
- **\`title\`**: hasta ${PUBLISH_TITLE_MAX} letras, mejor menos de 50. Va también escrito grande en la portada: tiene que dar ganas de mirar y **cumplir** lo que promete. Una idea concreta, sin punto final, sin emojis y sin MAYÚSCULAS sostenidas.
- **\`description\`**: de 2 a 5 frases cortas (hasta ${PUBLISH_DESCRIPTION_MAX} letras). La primera se lee sin abrir el texto: que enganche y no repita el título. Después, qué se lleva quien mira y, si el video o el pedido lo piden, qué hacer (escribir, comentar, seguir).
- **\`hashtags\`**: de ${PUBLISH_HASHTAGS.min} a ${PUBLISH_HASHTAGS.max}, en minúsculas, del tema y del rubro. Nada genérico como #fyp o #viral.

## Reglas
- Solo lo que está en los archivos: no agregues promesas, resultados ni características que el video no dice.
- **Números**: solo los que están en \`video.txt\`, \`pedido.txt\`, \`datos.txt\` o los precios y casos de \`marca.md\`. Si falta uno, decilo sin número.
- En el tono de \`marca.md\`; si no está, español rioplatense con voseo.
- Los hashtags no van en el título ni en la descripción.
`;

/** El pedido: uno nuevo, o un cambio sobre el actual (`texto-actual.txt`). */
export function publishPrompt(input: { note: string | null; hasCurrent: boolean }): string {
  if (input.note && input.hasCurrent) {
    return `\`texto-actual.txt\` es el texto actual. Cambialo según este pedido del operador: «${input.note}». Mantené lo que no pide cambiar.`;
  }
  return `Escribí el texto para publicar este video.${input.note ? ` El operador pide: «${input.note}».` : ""}`;
}

export const publishCorrection = (problems: readonly string[]) =>
  `\n\nTu texto anterior tenía estos problemas. Escribilo de nuevo, corregido:\n${problems.map((p) => `- ${p}`).join("\n")}`;

// ───────────── la portada ─────────────

/** Lo que dibuja la composición `cover`: el video limpio en un cuadro, y el título. */
export type CoverProps = {
  video: { kind: "camera"; props: CameraVideoProps } | { kind: "edit"; props: EditVideoProps };
  title: string;
};

/** Un video a cámara sin nada escrito encima ni sonido: la persona y las tomas. */
export const cleanCameraProps = (props: CameraVideoProps): CameraVideoProps => ({
  ...props,
  hook: null,
  accents: [],
  behind: [],
  sideLogo: null,
  signs: [],
  steps: null,
  compare: null,
  closing: null,
  covers: props.covers.map((cover) => ({ ...cover, mark: null })),
  captions: { ...props.captions, settings: { ...props.captions.settings, show: false } },
  sound: {
    make: { ...props.sound.make, music: null, effects: null },
    music: null,
    effects: null,
    takes: 0,
  },
});

/** Lo mismo con uno por tomas. */
export const cleanEditProps = (props: EditVideoProps): EditVideoProps => ({
  ...props,
  plan: {
    ...props.plan,
    scenes: props.plan.scenes.map((scene) => ({ ...scene, title: "", chips: [], texts: [] })),
    end: null,
    captions: { ...captionsOf(props.plan, props.format, props.voiceSource), show: false },
  },
  music: null,
  logo: null,
  voice: null,
});

/** El cuadro de ese segundo, sin pasarse del final (la placa del cierre no se dibuja). */
export const coverFrame = (second: number, frames: number) =>
  Math.max(0, Math.min(frames - 1, Math.round(second * EDIT_FPS)));

/** Lo que ocupa el título: de ancho y, como mucho, de alto; y dónde termina. */
const COVER_BOX = {
  // Los perfiles muestran las portadas verticales recortadas a 3:4: el título queda adentro.
  "9x16": { width: 0.84, height: 0.3, bottom: 0.82, biggest: 0.15 },
  "16x9": { width: 0.86, height: 0.46, bottom: 0.92, biggest: 0.1 },
} as const;
/** De un renglón al siguiente, en partes de la letra. */
export const COVER_LINE = 1.12;

export type CoverTitle = {
  /** Los renglones de antes de los dos puntos (van resaltados); vacío si el título no los tiene. */
  head: string[];
  lines: string[];
  size: number;
  /** Dónde termina el bloque, en píxeles. */
  bottom: number;
};

/**
 * El título en las dos letras del video (ADR 0047), o null si usa la de la marca. Los dos puntos que
 * separan una parte de la otra no se dibujan: ya las separa el cambio de letra.
 */
export function coverTypeBlock(
  title: string,
  type: CameraType,
  format: EditFormat,
): { pair: TypePair; block: TypeBlock; bottom: number } | null {
  const pair = typePair(type);
  if (!pair) return null;
  const frame = EDIT_SIZE[format];
  const box = COVER_BOX[format];
  const { head, tail } = splitTitle(title);
  const block = typeBlock(
    title,
    pair,
    {
      width: frame.width * box.width,
      height: frame.height * box.height,
      short: Math.min(frame.width, frame.height),
    },
    "first",
    0,
    tail ? [head, tail] : null,
  );
  return { pair, block, bottom: Math.round(frame.height * box.bottom) };
}

/** Cómo entra el título: los renglones con los que la letra queda más grande. */
export function coverTitleLayout(title: string, format: EditFormat): CoverTitle {
  const frame = EDIT_SIZE[format];
  const box = COVER_BOX[format];
  const { head, tail } = splitTitle(title);
  const tops = tail ? [1, 2].map((n) => balancedLines(head, n)) : [[]];
  const rests = [1, 2, 3, 4, 5].map((n) => balancedLines(tail || head, n));
  let best: CoverTitle | null = null;
  for (const top of tops) {
    for (const lines of rests) {
      const all = [...top, ...lines];
      const size = Math.floor(
        Math.min(
          (frame.width * box.width) / Math.max(...all.map(bigWidth)),
          (frame.height * box.height) / (all.length * COVER_LINE),
          frame.width * box.biggest,
        ),
      );
      // Un renglón más tiene que valer la pena.
      if (best && size <= best.size * 1.05) continue;
      best = { head: top, lines, size, bottom: Math.round(frame.height * box.bottom) };
    }
  }
  if (!best) throw new Error("título vacío");
  return best;
}
