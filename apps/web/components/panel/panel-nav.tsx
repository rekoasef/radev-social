"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  currentSection,
  type PanelSection,
  type PanelSpace,
  panelSpaces,
  sharedSections,
  spaceOf,
} from "./sections";

/** Pending counts per section href (the review queue, videos waiting), shown next to its label. */
export type NavBadges = Readonly<Record<string, number>>;

function Badge({ count, className }: { count: number | undefined; className: string }) {
  if (!count) return null;
  return (
    <span className={className}>
      {count}
      <span className="sr-only"> pendientes</span>
    </span>
  );
}

/** The sections of the page's space; on the shared pages (brands, settings), those. */
function useSections() {
  const pathname = usePathname();
  const sections = spaceOf(pathname)?.sections ?? sharedSections;
  return { sections, current: currentSection(sections, pathname) };
}

function spaceCount(space: PanelSpace, badges: NavBadges) {
  return space.sections.reduce((sum, section) => sum + (badges[section.href] ?? 0), 0);
}

/**
 * Carruseles · Estudio: two systems in one panel (ADR 0042). Its count adds up what waits in
 * the space, so the other one is never forgotten.
 */
export function SpaceSwitcher({
  badges = {},
  className = "",
}: {
  badges?: NavBadges;
  className?: string;
}) {
  const pathname = usePathname();
  const active = spaceOf(pathname);

  return (
    <nav aria-label="Espacios" className={className}>
      <ul className="space-switch">
        {panelSpaces.map((space) => (
          <li key={space.id} className="contents">
            <Link
              href={space.home}
              className="space-key"
              aria-current={space.id === active?.id ? "page" : undefined}
            >
              {space.label}
              <Badge count={spaceCount(space, badges)} className="nav-badge" />
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}

/** Marcas and Ajustes: shared by both spaces, they live in the top bar (desktop). */
export function SharedLinks() {
  const pathname = usePathname();
  const current = currentSection(sharedSections, pathname);

  return (
    <nav aria-label="Compartido" className="hidden items-center gap-1 md:flex">
      {sharedSections.map((section) => {
        const Icon = section.icon;
        return (
          <Link
            key={section.href}
            href={section.href}
            className="shared-key"
            aria-current={section === current ? "page" : undefined}
          >
            <Icon className="size-3.5" aria-hidden="true" />
            {section.label}
          </Link>
        );
      })}
    </nav>
  );
}

function sectionContent(section: PanelSection, badges: NavBadges, phone: boolean) {
  const Icon = section.icon;
  return (
    <>
      <Icon className={phone ? "size-5" : "size-3.5"} aria-hidden="true" />
      {phone ? <span className="dock-label">{section.short}</span> : section.label}
      <Badge count={badges[section.href]} className={phone ? "dock-badge" : "nav-badge"} />
    </>
  );
}

/** Desktop: a row of console keys under the top bar, with the sections of the current space. */
export function PanelNav({ badges = {} }: { badges?: NavBadges }) {
  const { sections, current } = useSections();

  return (
    <nav aria-label="Secciones" className="hidden md:block">
      <ul className="flex items-stretch gap-1">
        {sections.map((section) => (
          <li key={section.href}>
            <Link
              href={section.href}
              className="nav-key"
              aria-current={section === current ? "page" : undefined}
            >
              {sectionContent(section, badges, false)}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}

/** Phone: fixed dock at the bottom, within thumb reach. */
export function PanelDock({ badges = {} }: { badges?: NavBadges }) {
  const { sections, current } = useSections();

  return (
    <nav aria-label="Secciones" className="dock md:hidden">
      <ul
        className="grid"
        style={{ gridTemplateColumns: `repeat(${sections.length}, minmax(0, 1fr))` }}
      >
        {sections.map((section) => (
          <li key={section.href}>
            <Link
              href={section.href}
              className="dock-key"
              aria-current={section === current ? "page" : undefined}
            >
              {sectionContent(section, badges, true)}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
