// The look of an on-camera video (ADR 0052): its style, types, text animation, set of
// effects, transition and music. The code leaves out what the brand's last videos used and the AI chooses among the rest, so that they
// do not all come out the same. What it answers wrong is replaced here: a look never stops a cut.
// No I/O.
import { z } from "zod";
import { CAMERA_MOTION_LABELS, type CameraMotion, cameraMotionSchema } from "./motion";
import { type CameraMovementChoice, cameraMovementChoiceSchema } from "./movements";
import { MUSIC_TRACK_LABELS, type MusicTrack, musicTrackSchema } from "./music";
import { SOUND_KIT_LABELS, type SoundKit, soundKitSchema } from "./sound";
import { CAMERA_STYLE_LABELS, type CameraStyle, cameraStyleSchema } from "./style";
import {
  CAMERA_TRANSITION_LABELS,
  type CameraTransitionChoice,
  cameraTransitionChoiceSchema,
  cameraTransitionSchema,
} from "./transitions";
import { CAMERA_TYPE_LABELS, type CameraType, cameraTypeSchema } from "./type";

export type CameraLook = {
  style: CameraStyle;
  type: CameraType;
  motion: CameraMotion;
  kit: SoundKit;
  transition: CameraTransitionChoice;
  movement: CameraMovementChoice;
  track: MusicTrack;
};
/** All but the movement: the camera is decided moment by moment (ADR 0053, D3). */
type Part = Exclude<keyof CameraLook, "movement">;
const PARTS = [
  "style",
  "type",
  "motion",
  "kit",
  "transition",
  "track",
] as const satisfies readonly Part[];

/** The library: everything the AI can choose from. The brand's own type, and no
 * transition or movement at all, are only for the operator. */
const LIBRARY: { [P in Part]: readonly CameraLook[P][] } = {
  style: cameraStyleSchema.options,
  type: cameraTypeSchema.options.filter((t) => t !== "brand"),
  motion: cameraMotionSchema.options,
  kit: soundKitSchema.options,
  transition: cameraTransitionSchema.options,
  track: musicTrackSchema.options,
};

/** How many of the brand's last videos count as recent. */
export const LOOK_RECENT = 2;
/** With fewer than this left there is nothing to choose: only the last video's goes out. */
const LEAST_OPTIONS = 2;

/** What does not go together, whatever the topic. */
const CLASHES: readonly Partial<CameraLook>[] = [
  { style: "sober", kit: "digital" },
  { style: "sober", type: "street" },
  { style: "sober", type: "comic" },
  // Words that crash in, only with energy; letters that change, with the sounds of a screen.
  { style: "sober", motion: "slam" },
  { style: "lively", motion: "slam" },
  { kit: "classic", motion: "decode" },
  { kit: "film", motion: "decode" },
  { style: "sober", motion: "decode" },
  // Sober, only the quiet ones.
  { style: "sober", transition: "drop" },
  { style: "sober", transition: "zoom" },
  { style: "sober", transition: "spin" },
  { style: "sober", transition: "flash" },
  { style: "sober", transition: "glitch" },
  // The music in the tone of the camera.
  { style: "sober", track: "house" },
  { style: "sober", track: "trap" },
  { style: "energetic", track: "calm" },
  // Broken signal, only with the sounds of a screen.
  { kit: "classic", transition: "glitch" },
  { kit: "film", transition: "glitch" },
];

/** The AI's answer, as loose as it can be: `chooseLook` decides what counts. */
export const cameraLookAnswerSchema = z.object({
  style: z.string().max(20),
  type: z.string().max(20),
  motion: z.string().max(20),
  kit: z.string().max(20),
  transition: z.string().max(20),
  track: z.string().max(20),
  /** The request or a guide asks for this look: then what was used lately is fine too. */
  asked: z.boolean(),
  /** Why it suits this video, for the operator. */
  why: z.string().max(240),
});
export type CameraLookAnswer = z.infer<typeof cameraLookAnswerSchema>;

/** What the cut keeps: the look it started with and why (null: the code had to choose a part). */
export const cameraLookSchema = z.object({
  style: cameraStyleSchema,
  type: cameraTypeSchema,
  motion: cameraMotionSchema,
  kit: soundKitSchema,
  transition: cameraTransitionChoiceSchema.default("none"),
  movement: cameraMovementChoiceSchema.default("none"),
  track: musicTrackSchema.default("groove"),
  why: z.string().min(1).nullable(),
});
export type CameraLookDoc = z.infer<typeof cameraLookSchema>;

/** The look a brand fixed for its new videos (ADR 0054), as it is kept. */
export const brandLookSchema = cameraLookSchema.omit({ why: true });

/** Said when the look is the brand's: nobody chose it for this video. */
export const BRAND_LOOK_WHY = "Es el estilo fijo de la marca.";

/** A look in a few words, for the operator. */
export const describeLook = (look: CameraLook): string =>
  [
    CAMERA_STYLE_LABELS[look.style].name,
    `letras ${CAMERA_TYPE_LABELS[look.type].name}`,
    `textos ${CAMERA_MOTION_LABELS[look.motion].name}`,
    `sonidos ${SOUND_KIT_LABELS[look.kit].name}`,
    look.transition === "none"
      ? "corte seco"
      : `transición ${CAMERA_TRANSITION_LABELS[look.transition].name}`,
    `música ${MUSIC_TRACK_LABELS[look.track].name}`,
  ].join(" · ");

export const sameLook = (a: CameraLook, b: CameraLook): boolean =>
  a.movement === b.movement && PARTS.every((part) => a[part] === b[part]);

/** The look a cut has now; what an old one does not say is what it looks like without it. */
export const cameraLookOf = (plan: {
  style?: CameraStyle | undefined;
  type?: CameraType | undefined;
  motion?: CameraMotion | undefined;
  sound?: { kit?: SoundKit | undefined; track?: MusicTrack | undefined } | undefined;
  transition?: CameraTransitionChoice | undefined;
  movement?: CameraMovementChoice | undefined;
}): CameraLook => ({
  style: plan.style ?? "lively",
  type: plan.type ?? "brand",
  motion: plan.motion ?? "jump",
  kit: plan.sound?.kit ?? "classic",
  transition: plan.transition ?? "none",
  movement: plan.movement ?? "none",
  track: plan.sound?.track ?? "groove",
});

export type LookOffer = {
  /** What the AI can choose, part by part. */
  fresh: { [P in Part]: readonly CameraLook[P][] };
  /** The types the brand fixed (ADR 0047); null: the AI chooses them. */
  fixedType: CameraType | null;
  /** The whole look the brand fixed (ADR 0054); null or missing: there is something to choose. */
  fixed?: CameraLook | null;
};

/** What there is to choose for a new video. `recent`: the brand's last ones, the newest first. */
export function lookOffer(
  recent: readonly CameraLook[],
  fixedType: CameraType | null = null,
): LookOffer {
  const left = <P extends Part>(part: P): readonly CameraLook[P][] => {
    const all = LIBRARY[part];
    for (let videos = LOOK_RECENT; videos > 0; videos--) {
      const used = new Set(recent.slice(0, videos).map((look) => look[part]));
      const rest = all.filter((option) => !used.has(option));
      if (rest.length >= LEAST_OPTIONS) return rest;
    }
    return all;
  };
  return {
    fresh: {
      style: left("style"),
      type: left("type"),
      motion: left("motion"),
      kit: left("kit"),
      transition: left("transition"),
      track: left("track"),
    },
    fixedType,
  };
}

const clashes = (look: Partial<CameraLook>) =>
  CLASHES.some((clash) => PARTS.every((p) => clash[p] === undefined || clash[p] === look[p]));

/** The look of the video: the AI's where it can be, and the first that goes with the rest where not. */
export function chooseLook(answer: CameraLookAnswer | null, offer: LookOffer): CameraLookDoc {
  // The brand's look is the operator's word, and it is what makes its videos look like its own.
  if (offer.fixed) return { ...offer.fixed, why: BRAND_LOOK_WHY };
  let replaced = answer === null;
  const pick = <P extends Part>(part: P, before: Partial<CameraLook>): CameraLook[P] => {
    const goes = (option: CameraLook[P]) => !clashes({ ...before, [part]: option });
    const options = answer?.asked ? LIBRARY[part] : offer.fresh[part];
    const wanted = options.find((option) => option === answer?.[part]);
    if (wanted !== undefined && goes(wanted)) return wanted;
    replaced = true;
    return (offer.fresh[part].find(goes) ??
      LIBRARY[part].find(goes) ??
      LIBRARY[part][0]) as CameraLook[P];
  };
  const style = pick("style", {});
  // The brand's types are the operator's word: nothing is said against them.
  const type = offer.fixedType ?? pick("type", { style });
  const motion = pick("motion", { style, type });
  const kit = pick("kit", { style, motion });
  const transition = pick("transition", { style, motion, kit });
  const track = pick("track", { style, motion, kit, transition });
  const why = answer?.why.trim();
  return {
    style,
    type,
    motion,
    kit,
    transition,
    movement: "none",
    track,
    why: replaced || !why ? null : why,
  };
}

/** `look.json`: every option with what it is like, and the ones used lately marked. */
export function lookJson(offer: LookOffer): string {
  const { fixed } = offer;
  if (fixed) {
    const one = (id: string, label?: { name: string; hint: string }) => [
      { id, ...label, fijoDeLaMarca: true },
    ];
    return JSON.stringify(
      {
        style: one(fixed.style, CAMERA_STYLE_LABELS[fixed.style]),
        type: one(fixed.type, CAMERA_TYPE_LABELS[fixed.type]),
        motion: one(fixed.motion, CAMERA_MOTION_LABELS[fixed.motion]),
        kit: one(fixed.kit, SOUND_KIT_LABELS[fixed.kit]),
        transition: one(
          fixed.transition,
          fixed.transition === "none" ? undefined : CAMERA_TRANSITION_LABELS[fixed.transition],
        ),
        track: one(fixed.track, MUSIC_TRACK_LABELS[fixed.track]),
      },
      null,
      1,
    );
  }
  const list = <P extends Part>(
    part: P,
    labels: Record<CameraLook[P], { name: string; hint: string }>,
  ) =>
    LIBRARY[part].map((id) => ({
      id,
      ...labels[id],
      ...(offer.fresh[part].includes(id) ? {} : { usadoHacePoco: true }),
    }));
  return JSON.stringify(
    {
      style: list("style", CAMERA_STYLE_LABELS),
      type: offer.fixedType
        ? [{ id: offer.fixedType, ...CAMERA_TYPE_LABELS[offer.fixedType], fijoDeLaMarca: true }]
        : list("type", CAMERA_TYPE_LABELS),
      motion: list("motion", CAMERA_MOTION_LABELS),
      kit: list("kit", SOUND_KIT_LABELS),
      transition: list("transition", CAMERA_TRANSITION_LABELS),
      track: list("track", MUSIC_TRACK_LABELS),
      noVanJuntos: CLASHES,
    },
    null,
    1,
  );
}

/** Added to the cut's rules when it has to choose a look. */
export const CAMERA_LOOK_RULES = `

## El look (\`look\`)
\`look.json\` trae lo que hay para elegir: el estilo de la cámara (\`style\`), las letras (\`type\`), cómo entran los textos (\`motion\`), los efectos de sonido (\`kit\`), la transición principal del video (\`transition\`: la que más se repite en \`effects\`) y la música (\`track\`). Elegí un \`id\` de cada uno.
- Que salga del tema y de cómo habla la persona: algo serio o delicado no va con golpes de cámara; una promo o un consejo rápido, sí. Que los seis vayan en el mismo tono.
- No elijas lo que dice \`usadoHacePoco\`: los últimos videos de la marca ya se ven así. Única excepción: que el pedido o una guía pidan ese look; ahí va \`asked\` en true. Si nadie pidió un look, \`asked\` va en false.
- Si dice \`fijoDeLaMarca\`, ya está elegido: contestá ese \`id\` y hacé que la cámara y los efectos vayan en ese tono.
- No juntes lo que está en \`noVanJuntos\`.
- \`why\`: una frase para el cliente, con lo que tiene este video que pide ese look. Nada de «es moderno» ni «llama la atención»: eso vale para cualquiera.`;
