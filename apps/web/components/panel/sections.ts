import {
  BookText,
  CalendarDays,
  ChartColumn,
  Clapperboard,
  ClipboardCheck,
  House,
  Layers,
  Lightbulb,
  type LucideIcon,
  Palette,
  Scissors,
  Settings,
} from "lucide-react";

export type PanelSection = {
  label: string;
  /** Short label for the phone dock. */
  short: string;
  icon: LucideIcon;
  href: string;
};

export type SpaceId = "carousels" | "studio";

/**
 * The panel holds two systems that share the infrastructure (ADR 0042): carousels and the
 * video studio. Each one has its own sections; brands and settings belong to both.
 * The pages of each space live in their route group: `app/(panel)/(carousels)` and
 * `app/(panel)/(studio)`.
 */
export type PanelSpace = {
  id: SpaceId;
  label: string;
  /** Where the space switcher takes you. */
  home: string;
  sections: readonly PanelSection[];
};

export const panelSpaces: readonly PanelSpace[] = [
  {
    id: "carousels",
    label: "Carruseles",
    home: "/",
    sections: [
      { label: "Inicio", short: "Inicio", icon: House, href: "/" },
      { label: "Revisar", short: "Revisar", icon: ClipboardCheck, href: "/review" },
      { label: "Posts", short: "Posts", icon: Layers, href: "/posts" },
      { label: "Ideas", short: "Ideas", icon: Lightbulb, href: "/ideas" },
      { label: "Calendario", short: "Agenda", icon: CalendarDays, href: "/calendar" },
      { label: "Métricas", short: "Métricas", icon: ChartColumn, href: "/metrics" },
    ],
  },
  {
    id: "studio",
    label: "Estudio",
    home: "/videos",
    sections: [
      { label: "Videos", short: "Videos", icon: Clapperboard, href: "/videos" },
      { label: "Editar mi material", short: "Editar", icon: Scissors, href: "/edits" },
      { label: "Guías", short: "Guías", icon: BookText, href: "/guides" },
    ],
  },
];

/** Shared by both spaces: they sit in the top bar, outside the space's sections. */
export const sharedSections: readonly PanelSection[] = [
  { label: "Marcas", short: "Marcas", icon: Palette, href: "/brands" },
  { label: "Ajustes", short: "Ajustes", icon: Settings, href: "/settings" },
];

function matches(href: string, pathname: string) {
  if (href === "/") return pathname === "/";
  return pathname === href || pathname.startsWith(`${href}/`);
}

/** The section the page belongs to: the longest href that matches, so a nested section wins over its parent. */
export function currentSection(
  sections: readonly PanelSection[],
  pathname: string,
): PanelSection | undefined {
  let best: PanelSection | undefined;
  for (const section of sections) {
    if (matches(section.href, pathname) && section.href.length > (best?.href.length ?? -1)) {
      best = section;
    }
  }
  return best;
}

/** The space of a page, or undefined for the shared pages (brands, settings). */
export function spaceOf(pathname: string): PanelSpace | undefined {
  return panelSpaces.find((space) => currentSection(space.sections, pathname));
}
