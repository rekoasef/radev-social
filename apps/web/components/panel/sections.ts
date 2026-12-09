import {
  CalendarDays,
  ChartColumn,
  Clapperboard,
  ClipboardCheck,
  House,
  Layers,
  Lightbulb,
  type LucideIcon,
  Palette,
  Settings,
} from "lucide-react";

export type PanelSection = {
  label: string;
  /** Short label for the phone dock. */
  short: string;
  icon: LucideIcon;
  /** Present only once the section exists. */
  href?: string;
  /** Roadmap phase that builds it, shown while it is off air. */
  phase?: number;
  /** Other paths that belong to the section (editing your material lives in Videos, ADR 0037). */
  also?: readonly string[];
};

// Future sections stay visible but inert: the operator sees where the panel is going
// without landing on empty pages.
export const panelSections: readonly PanelSection[] = [
  { label: "Inicio", short: "Inicio", icon: House, href: "/" },
  { label: "Revisar", short: "Revisar", icon: ClipboardCheck, href: "/review" },
  { label: "Posts", short: "Posts", icon: Layers, href: "/posts" },
  { label: "Ideas", short: "Ideas", icon: Lightbulb, href: "/ideas" },
  { label: "Calendario", short: "Agenda", icon: CalendarDays, href: "/calendar" },
  { label: "Métricas", short: "Métricas", icon: ChartColumn, href: "/metrics" },
  { label: "Videos", short: "Videos", icon: Clapperboard, href: "/videos", also: ["/edits"] },
  { label: "Marcas", short: "Marcas", icon: Palette, href: "/brands" },
  { label: "Ajustes", short: "Ajustes", icon: Settings, href: "/settings" },
];
