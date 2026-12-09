import type { EditAssetKind, EditFormat, EditVoiceSource } from "@radev/core";
import { type EditPlan, sceneScreenTexts } from "./plan";

// Lo que se le manda a `claude -p` para armar el primer corte y para controlarlo (ADR 0037). Parte
// de las reglas de la prueba de la casa (`spikes/video-edit`), con lo que falló ahí escrito como
// regla: no decir que se ve lo que no se ve y no nombrar una acción que no está en el tramo.

export type EditPlanRulesInput = {
  format: EditFormat;
  voice: EditVoiceSource;
  /** Duración de la voz que subió el operador (solo con `voice: "uploaded"`). */
  voiceSeconds: number | null;
  hasLogo: boolean;
  /** El nombre corto de la música subida (`m1`), o null. */
  music: string | null;
  hasBrand: boolean;
};

const FORMAT_RULES: Record<EditFormat, string> = {
  "9x16":
    "- El video es vertical (9:16). Las tomas horizontales se recortan al centro: elegí momentos donde lo importante quede en el medio.",
  "16x9":
    "- El video es horizontal (16:9). Las tomas verticales y las fotos cuadradas se muestran enteras sobre un fondo desenfocado.",
};

function voiceRule(voice: EditVoiceSource, voiceSeconds: number | null): string {
  if (voice === "elevenlabs") {
    return "- `say`: lo que dice la voz en esa escena, en español rioplatense con voseo, frases cortas y con el tono que pida el cliente. Tiene que entrar en su escena: 2,5 palabras por segundo como máximo. Alguna escena puede ir sin relato.";
  }
  if (voice === "uploaded") {
    const length = voiceSeconds ? ` (${voiceSeconds.toFixed(1).replace(".", ",")} s)` : "";
    return `- La voz la grabó el cliente (\`a1\`): \`say\` va vacío en todas las escenas. El video dura lo mismo que su voz${length}.`;
  }
  return "- El video va sin voz: `say` va vacío en todas las escenas. Lo cuentan los textos en pantalla y la música.";
}

/** El CLAUDE.md del plan: cómo se arma un primer corte. */
export function editPlanRules(input: EditPlanRulesInput): string {
  const music = input.music
    ? `- \`music\`: usá \`${input.music}\`, la música que subió el cliente.`
    : "- `music`: `asset: null` (va una música de fondo propia).";
  return [
    "# Editor de videos cortos",
    "Sos editor de videos para redes. Recibís cuadros de las tomas y las fotos que subió el cliente, su pedido y sus datos. Todavía no editás: proponés el primer corte (el plan), que el cliente después mira y cambia.",
    FORMAT_RULES[input.format],
    "- Mirá los cuadros y elegí qué archivo va en cada escena (`asset`, el nombre corto de `material.json`), desde qué segundo (`from`) y cuánto dura (`seconds`, de 1 a 12). `from + seconds` (por `speed`, si la escena la tiene) no puede pasar la duración de la toma. Una foto empieza en 0.",
    "- Duración total: la que pida el cliente; si no la dice, entre 20 y 35 segundos. Nunca menos de 10 ni más de 90.",
    voiceRule(input.voice, input.voiceSeconds),
    "- La primera escena es el gancho: una pregunta o una frase que frene el dedo, nunca un saludo ni «bienvenidos». Usá la toma más linda.",
    "- `title`: texto grande que ve el público, en el gancho y en alguna escena clave; vacío en el resto. `chips`: datos cortos del cliente que aparecen en pantalla («2 habitaciones», «Pileta»); vacío si la escena no da un dato. Nunca etiquetas internas como «intro» o «aérea».",
    `- \`end\`: la placa final sobre la última escena, con un título y una invitación a actuar (\`cta\`)${input.hasLogo || input.hasBrand ? ", junto al logo" : ""}. null si el video no la necesita. Con placa, la última escena no muestra sus textos (\`title\`, \`chips\`): lo que tenga que leerse va en una escena anterior o en la placa.`,
    music,
    "- `volume` de la música: entre 0,1 y 0,3 si hay voz; hasta 0,6 si no.",
    "- Descartá lo movido, repetido, vacío o feo, y contalo en `discarded`.",
    "- Antes de decir que una toma muestra algo, comprobá que se distinga en sus cuadros. Si no se distingue, nombralo como dato («además tiene quincho»), nunca como lo que se está viendo.",
    "- Si la voz o un texto nombra una acción (cortar, prender, saltar), el tramo tiene que incluir el instante en que pasa: mirá los segundos de los cuadros.",
    "- Números (precios, medidas, cantidades, distancias, fechas): solo los que están en `pedido.txt` o `datos.txt`. Nunca inventes datos, contactos ni comodidades.",
    "- Nunca presentes una imagen como algo que no es. Lo que el cliente nombra y no se ve en ninguna toma va en `missing`.",
    "- `keepSound`: true cuando vale la pena el sonido original de la toma (un golpe, el fuego, el agua, alguien que habla).",
    input.hasBrand ? "- `marca.md` es cómo habla la marca: respetá su tono." : "",
    "- En `plan-actual.json` puede haber cambios que el cliente hizo a mano: `id`, `speed`, `position`, `framing`, `motion`, `texts`, `filter`, `transition`, `volume` y, en el plan, `audio`. Copialos tal cual en las escenas que no cambian. Si una escena tiene `texts`, lo que se lee en pantalla es eso: cambialo ahí y dejá `title` y `chips` vacíos. En una escena nueva no los pongas.",
    "- `idea`, `why`, `missing`, `discarded` y `questions` los lee el cliente: claros y sin tecnicismos. En `questions`, solo lo que de verdad necesitás que aclare.",
  ]
    .filter(Boolean)
    .join("\n");
}

export type EditMaterialEntry = {
  ref: string;
  kind: EditAssetKind;
  originalName: string;
  seconds: number | null;
  width: number | null;
  height: number | null;
};

const KIND_NAMES: Record<EditAssetKind, string> = {
  video: "video",
  photo: "foto",
  logo: "logo",
  music: "música",
  voice: "voz",
};

/** `material.json`: lo que el código sabe de cada archivo (la IA ve los cuadros aparte). */
export function editMaterialJson(entries: readonly EditMaterialEntry[]): string {
  return JSON.stringify(
    entries.map((entry) => ({
      asset: entry.ref,
      tipo: KIND_NAMES[entry.kind],
      archivo: entry.originalName,
      ...(entry.seconds !== null ? { segundos: Math.round(entry.seconds * 10) / 10 } : {}),
      ...(entry.width && entry.height
        ? { orientacion: entry.width >= entry.height ? "horizontal" : "vertical" }
        : {}),
    })),
    null,
    1,
  );
}

/** El pedido de la vuelta: primer corte, cambio pedido por el cliente o material nuevo. */
export function editPlanPrompt(revision: { note: string | null } | null): string {
  const ask = "Devolvé solo el objeto que pide el schema, con el plan entero (todas las escenas).";
  if (!revision) {
    return `Mirá los cuadros y proponé el primer corte según \`pedido.txt\`, \`datos.txt\` y \`material.json\`. ${ask}`;
  }
  if (revision.note) {
    return `El cliente miró el corte actual (\`plan-actual.json\`) y pide este cambio:\n«${revision.note}»\n\nRehacé el plan con ese cambio y dejá igual lo que no toca. Si el cambio pide algo que el material no tiene o un dato que no está en \`datos.txt\`, no lo inventes: decilo en \`missing\` o en \`questions\`. ${ask}`;
  }
  return `El cliente sumó material al corte actual (\`plan-actual.json\`). Mirá los cuadros de todo el material y rehacé el plan aprovechando lo nuevo; dejá lo que funciona. ${ask}`;
}

/** La segunda vuelta cuando el código encontró problemas: los mismos datos más qué corregir. */
export function editPlanCorrection(plan: EditPlan, problems: readonly string[]): string {
  return `\n\nTu plan anterior:\n${JSON.stringify(plan)}\n\nTiene estos problemas. Corregilos y devolvé el plan entero:\n${problems.map((p) => `- ${p}`).join("\n")}`;
}

/** El CLAUDE.md del control: escena por escena, ¿lo que se ve acompaña lo que se dice? */
export const EDIT_CHECK_RULES = `# Control de un corte de video
Otra persona armó el corte. Vos comprobás, escena por escena, que lo que se ve acompañe lo que se dice. Los cuadros de cada escena son lo que va a ver el público en ese tramo.
1. Primero escribí en \`seen\` qué se ve de verdad en los cuadros, sin mirar el relato.
2. Después comparalo con \`say\`, \`textos\` (lo que se lee en pantalla) y, en la última, la placa final.
Marcá \`ok: false\` si:
- el relato o un texto presenta algo como visible («tenés un quincho», «mirá la pileta», «la parrilla») y en los cuadros no se distingue con claridad;
- el relato nombra una acción (cortar, prender, nadar) y esa acción no llega a verse en el tramo;
- el tramo está movido, tapado o sin nada que mirar.
Está bien nombrar un dato del cliente (cantidad de personas, comodidades) como información, sin señalar la imagen como si lo mostrara.
Ante la duda, \`ok: false\`. En \`problem\` decí qué falla, claro y para el cliente (vacío si está bien). Una entrada por escena, con su número en \`scene\`.`;

/** `plan.json` del control: solo lo que ve y oye el público, nunca el porqué del editor. */
export function editCheckPlanJson(plan: EditPlan): string {
  const last = plan.scenes.length;
  return JSON.stringify(
    plan.scenes.map((scene, i) => ({
      scene: i + 1,
      say: scene.say,
      textos: sceneScreenTexts(scene),
      ...(i + 1 === last && plan.end ? { placaFinal: plan.end } : {}),
    })),
    null,
    1,
  );
}
