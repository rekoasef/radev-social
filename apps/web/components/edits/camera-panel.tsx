"use client";

import {
  type CameraCatalog,
  type CameraDemo,
  type CameraPlanDoc,
  cardPhoto,
  DEMO_LABELS,
  EDIT_FPS,
  GRAPHIC_ICONS,
  type GraphicIcon,
  PANEL_CHAPTER_MAX,
  PANEL_ITEM_MAX,
  PANEL_ITEMS,
  PANEL_KIND_LABELS,
  PANEL_NEEDS_PHOTO,
  PANEL_TITLE_MAX,
  type PanelScene,
  type PanelSceneKind,
  panelFrameSchema,
  panelSceneKindSchema,
  setScene,
} from "@radev/video";
import { X } from "lucide-react";
import type { CameraCutView } from "@/lib/camera-cut";
import { PanelSection, Toggle } from "./edit-panels";

// The panel that explains (ADR 0054, P6), by hand: a scene is added on the word under the cursor
// with what is said there, and its texts, icons and pictures are changed when it is picked.

const ICON_NAMES: Record<GraphicIcon, string> = {
  "arrow-down": "Flecha abajo",
  "arrow-right": "Flecha derecha",
  "arrow-up": "Flecha arriba",
  ban: "Prohibido",
  bell: "Campana",
  calendar: "Calendario",
  camera: "Cámara",
  captions: "Subtítulos",
  chart: "Gráfico",
  chat: "Mensaje",
  check: "Tilde",
  clock: "Reloj",
  cloud: "Nube",
  code: "Código",
  computer: "Computadora",
  "credit-card": "Tarjeta",
  database: "Base de datos",
  file: "Documento",
  folder: "Carpeta",
  gift: "Regalo",
  globe: "Mundo",
  heart: "Corazón",
  home: "Casa",
  idea: "Idea",
  image: "Imagen",
  key: "Llave",
  link: "Enlace",
  lock: "Candado",
  mail: "Correo",
  mic: "Micrófono",
  money: "Plata",
  music: "Música",
  package: "Paquete",
  phone: "Teléfono",
  pin: "Ubicación",
  play: "Reproducir",
  robot: "Robot",
  rocket: "Cohete",
  scissors: "Tijera",
  search: "Lupa",
  settings: "Ajustes",
  shield: "Escudo",
  shirt: "Remera",
  shop: "Negocio",
  sparkles: "Brillos",
  sliders: "Controles",
  star: "Estrella",
  table: "Tabla",
  target: "Objetivo",
  truck: "Envío",
  user: "Persona",
  users: "Personas",
  video: "Video",
  wallet: "Billetera",
  warning: "Atención",
  wand: "Varita",
  x: "Cruz",
  zap: "Rayo",
  sun: "Sol",
};

type Word = { id: number; text: string; frame: number | null };

const clean = (text: string) => text.replace(/[.,;:!?¿¡]+/g, "").slice(0, PANEL_ITEM_MAX);

/** A scene of a kind from a word on, with words said there; null: there is not enough said. */
export function sceneAt(
  kind: PanelSceneKind,
  words: readonly Word[],
  at: number,
  plan: CameraPlanDoc,
  catalog: CameraCatalog,
): PanelScene | null {
  const next = plan.panel?.scenes.find((s) => s.at > at)?.at ?? Number.POSITIVE_INFINITY;
  const after = words.filter((w) => w.id >= at && w.id < next);
  const start = after[0]?.frame ?? 0;
  const during = after.filter((w) => (w.frame ?? 0) < start + 4 * EDIT_FPS);
  const until = during.at(-1);
  const count = Math.max(PANEL_ITEMS[kind][0], kind === "cards" ? 2 : 1);
  if (!until || during.length < count) return null;
  const items = Array.from({ length: count }, (_, i) => {
    const word = during[Math.floor((i * during.length) / count)] ?? until;
    const photo = PANEL_NEEDS_PHOTO.has(kind)
      ? cardPhoto(catalog, catalog.moments[i % catalog.moments.length]?.id ?? null)
      : null;
    return { at: word.id, text: photo ? "" : clean(word.text), icon: null, photo };
  });
  return {
    kind,
    at,
    until: until.id,
    title: "",
    frame: kind === "show" ? "photo" : null,
    captions: false,
    items,
  };
}

export function PanelLibrary({
  hasMoments,
  onScene,
  onDemo,
}: {
  hasMoments: boolean;
  onScene: (kind: PanelSceneKind) => void;
  onDemo: (kind: CameraDemo["kind"]) => void;
}) {
  const card = (key: string, name: string, hint: string, onClick: () => void) => (
    <button
      key={key}
      type="button"
      aria-label={`Agregar: ${name}`}
      onClick={onClick}
      className="flex flex-col gap-0.5 rounded-md border border-bezel bg-console p-2 text-left hover:border-ink-faint focus-visible:outline-2 focus-visible:outline-tally-amber"
    >
      <span className="text-sm text-ink">{name}</span>
      <span className="text-xs text-ink-dim">{hint}</span>
    </button>
  );
  return (
    <>
      <PanelSection title="Agregar una escena">
        <p className="text-xs text-ink-dim">
          Entra donde está el cursor, arriba tuyo, mientras explicás algo.
        </p>
        <div className="grid grid-cols-2 gap-2">
          {panelSceneKindSchema.options
            .filter((kind) => hasMoments || !PANEL_NEEDS_PHOTO.has(kind))
            .map((kind) =>
              card(kind, PANEL_KIND_LABELS[kind].name, PANEL_KIND_LABELS[kind].hint, () =>
                onScene(kind),
              ),
            )}
        </div>
      </PanelSection>
      <PanelSection title="Mostrar lo que decís">
        <div className="grid grid-cols-2 gap-2">
          {(["filters", "light"] as const).map((kind) =>
            card(kind, DEMO_LABELS[kind].name, DEMO_LABELS[kind].hint, () => onDemo(kind)),
          )}
        </div>
      </PanelSection>
    </>
  );
}

/** The parts of the video («Paso 1»), and taking the whole panel off. */
export function PanelWhole({
  plan,
  onChange,
}: {
  plan: CameraPlanDoc;
  onChange: (next: (plan: CameraPlanDoc) => CameraPlanDoc, merge?: string) => void;
}) {
  const { panel } = plan;
  if (!panel) return null;
  const chapters = (next: typeof panel.chapters, merge?: string) =>
    onChange((p) => (p.panel ? { ...p, panel: { ...p.panel, chapters: next } } : p), merge);
  return (
    <>
      {panel.chapters.length > 0 && (
        <PanelSection title="Partes">
          <ul className="flex flex-col gap-2">
            {panel.chapters.map((chapter, i) => (
              <li key={chapter.at} className="flex items-center gap-2">
                <input
                  aria-label={`Nombre de la parte ${i + 1}`}
                  value={chapter.text}
                  maxLength={PANEL_CHAPTER_MAX}
                  lang="es"
                  onChange={(e) => {
                    const text = e.currentTarget.value;
                    chapters(
                      panel.chapters.map((c) => (c.at === chapter.at ? { ...c, text } : c)),
                      `chapter-${chapter.at}`,
                    );
                  }}
                  className="studio-field h-8 min-w-0 flex-1 text-sm"
                />
                <button
                  type="button"
                  className="studio-secondary h-8"
                  aria-label={`Sacar la parte ${i + 1}`}
                  onClick={() => chapters(panel.chapters.filter((c) => c.at !== chapter.at))}
                >
                  <X size={14} aria-hidden />
                </button>
              </li>
            ))}
          </ul>
        </PanelSection>
      )}
      <button
        type="button"
        className="studio-secondary w-fit"
        onClick={() => onChange((p) => ({ ...p, panel: null }))}
      >
        Sacar todo el panel
      </button>
    </>
  );
}

/** A picked scene: its kind, what each thing says, its icon or its picture and its word. */
export function SceneEditor({
  scene,
  words,
  moments,
  catalog,
  onChange,
  onRemove,
}: {
  scene: PanelScene;
  words: readonly Word[];
  moments: CameraCutView["moments"];
  catalog: CameraCatalog;
  onChange: (next: (plan: CameraPlanDoc) => CameraPlanDoc, merge?: string) => void;
  onRemove: () => void;
}) {
  const change = (next: Partial<Omit<PanelScene, "at" | "until">>, merge?: string) =>
    onChange((p) => setScene(p, scene.at, next), merge && `scene-${scene.at}-${merge}`);
  const item = (i: number, next: Partial<PanelScene["items"][number]>, merge?: string) =>
    change({ items: scene.items.map((old, n) => (n === i ? { ...old, ...next } : old)) }, merge);
  const inside = words.filter((w) => w.id >= scene.at && w.id <= scene.until);
  const [least, most] = PANEL_ITEMS[scene.kind];
  const last = scene.items.at(-1);
  const free = inside.find((w) => w.id > (last?.at ?? scene.at));
  const needsPhoto = PANEL_NEEDS_PHOTO.has(scene.kind);
  const kinds = panelSceneKindSchema.options.filter((kind) => {
    const [few, many] = PANEL_ITEMS[kind];
    const fits = scene.items.length >= few && scene.items.length <= many;
    return fits && (!PANEL_NEEDS_PHOTO.has(kind) || scene.items.every((i) => i.photo));
  });
  return (
    <PanelSection title="Escena del panel">
      <select
        aria-label="Cómo se ve la escena"
        value={scene.kind}
        onChange={(e) => change({ kind: panelSceneKindSchema.parse(e.currentTarget.value) })}
        className="studio-field h-9 text-sm"
      >
        {kinds.map((kind) => (
          <option key={kind} value={kind}>
            {PANEL_KIND_LABELS[kind].name}
          </option>
        ))}
      </select>
      <input
        aria-label="Renglón de arriba"
        placeholder="Renglón de arriba (opcional)"
        value={scene.title}
        maxLength={PANEL_TITLE_MAX}
        lang="es"
        onChange={(e) => change({ title: e.currentTarget.value }, "title")}
        className="studio-field h-9 text-sm"
      />
      {scene.kind === "show" && (
        <select
          aria-label="Dónde se ve la imagen"
          value={scene.frame ?? "photo"}
          onChange={(e) => change({ frame: panelFrameSchema.parse(e.currentTarget.value) })}
          className="studio-field h-9 text-sm"
        >
          <option value="photo">Como una foto</option>
          <option value="window">En una ventana de computadora</option>
          <option value="phone">En un celular</option>
        </select>
      )}
      <ol className="flex flex-col gap-4">
        {scene.items.map((one, i) => {
          const name = `${i + 1}`;
          return (
            // biome-ignore lint/suspicious/noArrayIndexKey: they only change place by their word
            <li key={i} className="flex flex-col gap-2 border-t border-bezel pt-3">
              <div className="flex items-center gap-2">
                <input
                  aria-label={`Texto ${name}`}
                  value={one.text}
                  maxLength={PANEL_ITEM_MAX}
                  lang="es"
                  onChange={(e) => item(i, { text: e.currentTarget.value }, `text-${i}`)}
                  className="studio-field h-8 min-w-0 flex-1 text-sm"
                />
                {scene.items.length > least && (
                  <button
                    type="button"
                    className="studio-secondary h-8"
                    aria-label={`Sacar ${name}`}
                    onClick={() => change({ items: scene.items.filter((_, n) => n !== i) })}
                  >
                    <X size={14} aria-hidden />
                  </button>
                )}
              </div>
              <div className="grid grid-cols-2 gap-2">
                <select
                  aria-label={`En qué palabra entra ${name}`}
                  value={one.at}
                  onChange={(e) => item(i, { at: Number(e.currentTarget.value) })}
                  className="studio-field h-8 text-sm"
                >
                  {inside
                    .filter(
                      (w) =>
                        w.id >= (scene.items[i - 1]?.at ?? scene.at) &&
                        w.id <= (scene.items[i + 1]?.at ?? scene.until),
                    )
                    .map((w) => (
                      <option key={w.id} value={w.id}>
                        En «{w.text}»
                      </option>
                    ))}
                </select>
                {scene.kind !== "title" && !needsPhoto && (
                  <select
                    aria-label={`Ícono ${name}`}
                    value={one.icon ?? ""}
                    onChange={(e) => {
                      const { value } = e.currentTarget;
                      item(i, { icon: GRAPHIC_ICONS.find((icon) => icon === value) ?? null });
                    }}
                    className="studio-field h-8 text-sm"
                  >
                    <option value="">Sin ícono</option>
                    {GRAPHIC_ICONS.map((icon) => (
                      <option key={icon} value={icon}>
                        {ICON_NAMES[icon]}
                      </option>
                    ))}
                  </select>
                )}
              </div>
              {scene.kind !== "title" && scene.kind !== "list" && moments.length > 0 && (
                <select
                  aria-label={`Imagen ${name}`}
                  value={one.photo?.moment ?? ""}
                  onChange={(e) =>
                    item(i, { photo: cardPhoto(catalog, e.currentTarget.value || null) })
                  }
                  className="studio-field h-8 text-sm"
                >
                  {!needsPhoto && <option value="">Sin imagen</option>}
                  {moments.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.ref}: {m.shows}
                    </option>
                  ))}
                </select>
              )}
            </li>
          );
        })}
      </ol>
      {scene.items.length < most && free && (!needsPhoto || last?.photo) && (
        <button
          type="button"
          className="studio-secondary w-fit"
          onClick={() =>
            change({
              items: [
                ...scene.items,
                {
                  at: free.id,
                  text: needsPhoto ? "" : clean(free.text),
                  icon: null,
                  photo: needsPhoto ? (last?.photo ?? null) : null,
                },
              ],
            })
          }
        >
          Sumar otro
        </button>
      )}
      <Toggle checked={scene.captions} onChange={(captions) => change({ captions })}>
        Dejar los subtítulos en esta escena
      </Toggle>
      <p className="text-xs text-ink-faint">
        Acá la cabeza queda debajo del panel; en el video exportado pasa por delante.
      </p>
      <button type="button" className="studio-secondary w-fit" onClick={onRemove}>
        Sacar la escena
      </button>
    </PanelSection>
  );
}
