"use client";

import type { BeforeAfter } from "@radev/video";
import {
  ArrowLeft,
  Captions,
  ChevronRight,
  Clapperboard,
  Film,
  type LucideIcon,
  Music,
  PanelTop,
  Redo2,
  ScrollText,
  Sparkles,
  TriangleAlert,
  Type,
  Undo2,
  WandSparkles,
} from "lucide-react";
import Link from "next/link";
import { type PointerEvent, type ReactNode, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { CameraExport } from "./camera-export";
import type { EditorMessage } from "./editor-model";

// The on-camera editor on a computer, laid out like CapCut (ADR 0053, step 5) and like the one of
// the takes (`edit-workspace.tsx`): the whole window. On the left, what can be added, in tabs; in
// the middle, the player; on the right, what is picked; underneath, the timeline, as tall as wanted.

export type CameraTool =
  | "script"
  | "material"
  | "texts"
  | "panel"
  | "effects"
  | "audio"
  | "captions"
  | "style"
  | "ai";

const TOOLS: { id: CameraTool; label: string; icon: LucideIcon }[] = [
  { id: "script", label: "Guion", icon: ScrollText },
  { id: "material", label: "Material", icon: Film },
  { id: "texts", label: "Textos", icon: Type },
  { id: "panel", label: "Panel", icon: PanelTop },
  { id: "effects", label: "Efectos", icon: WandSparkles },
  { id: "audio", label: "Audio", icon: Music },
  { id: "captions", label: "Subtítulos", icon: Captions },
  { id: "style", label: "Estilo", icon: Clapperboard },
  { id: "ai", label: "IA", icon: Sparkles },
];

const HEIGHT_KEY = "camera-timeline-height";
const LEAST = 170;
const FIRST = 320;

/** How tall the timeline is: dragged by its top edge, and kept in this browser. */
function useTimelineHeight() {
  const [height, setHeight] = useState(FIRST);
  const most = () => Math.max(LEAST, window.innerHeight - 52 - 240);
  const clamp = (n: number) => Math.round(Math.min(most(), Math.max(LEAST, n)));
  // biome-ignore lint/correctness/useExhaustiveDependencies: only what was kept, once
  useEffect(() => {
    const kept = Number(window.localStorage.getItem(HEIGHT_KEY));
    setHeight(clamp(kept || FIRST));
  }, []);
  const change = (n: number) => {
    const next = clamp(n);
    setHeight(next);
    window.localStorage.setItem(HEIGHT_KEY, String(next));
  };
  return [height, change] as const;
}

export function CameraWorkspace({
  bar,
  tool,
  onTool,
  panels,
  player,
  inspector,
  timeline,
}: {
  bar: ReactNode;
  tool: CameraTool | null;
  onTool: (tool: CameraTool | null) => void;
  panels: Record<CameraTool, ReactNode>;
  player: ReactNode;
  inspector: ReactNode;
  timeline: ReactNode;
}) {
  const [mounted, setMounted] = useState(false);
  const [height, setHeight] = useTimelineHeight();
  const grab = useRef<{ y: number; height: number } | null>(null);

  useEffect(() => {
    setMounted(true);
    // The page behind does not scroll while the editor covers it.
    const root = document.documentElement;
    const previous = root.style.overflow;
    root.style.overflow = "hidden";
    return () => {
      root.style.overflow = previous;
    };
  }, []);

  if (!mounted) return <div className="h-96" aria-busy />;
  return createPortal(
    <div
      className="fixed inset-0 z-50 grid bg-console text-ink"
      style={{
        gridTemplateRows: `52px minmax(0, 1fr) ${height}px`,
        gridTemplateColumns: `72px ${tool ? "minmax(300px, 25vw)" : "0px"} minmax(0, 1fr) 320px`,
      }}
    >
      {bar}

      <nav
        aria-label="Herramientas"
        className="row-start-2 flex flex-col gap-0.5 overflow-y-auto border-r border-bezel bg-panel p-1.5 [scrollbar-width:none]"
      >
        {TOOLS.map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            type="button"
            aria-pressed={tool === id}
            aria-controls="camera-tool"
            onClick={() => onTool(tool === id ? null : id)}
            className="studio-tab shrink-0"
          >
            <Icon size={18} aria-hidden />
            {label}
          </button>
        ))}
      </nav>

      <section
        id="camera-tool"
        aria-label={TOOLS.find((t) => t.id === tool)?.label}
        className={`row-start-2 min-h-0 min-w-0 overflow-y-auto border-r border-bezel bg-panel ${tool ? "p-4" : "invisible"}`}
      >
        {/* The words stay mounted: what is done with the chosen ones is shown on the right. */}
        <div className={tool === "script" ? "flex flex-col gap-6" : "hidden"}>{panels.script}</div>
        {tool && tool !== "script" && (
          <div key={tool} className="flex flex-col gap-6">
            {panels[tool]}
          </div>
        )}
      </section>

      <section
        aria-label="Reproductor"
        className="row-start-2 flex min-h-0 min-w-0 flex-col items-stretch p-3"
      >
        {player}
      </section>

      <aside
        aria-label="Lo elegido"
        className="row-start-2 flex min-h-0 flex-col gap-6 overflow-y-auto border-l border-bezel bg-panel p-4"
      >
        {inspector}
      </aside>

      <div className="relative col-span-4 row-start-3 min-h-0 border-t border-bezel bg-panel">
        <button
          type="button"
          aria-label="Alto de la línea de tiempo: arrastrá, o usá las flechas"
          className="absolute inset-x-0 -top-1 z-30 h-2 cursor-ns-resize touch-none hover:bg-tally-amber/50 focus-visible:bg-tally-amber/50"
          onPointerDown={(event: PointerEvent<HTMLButtonElement>) => {
            event.currentTarget.setPointerCapture(event.pointerId);
            grab.current = { y: event.clientY, height };
          }}
          onPointerMove={(event) => {
            if (grab.current) setHeight(grab.current.height + grab.current.y - event.clientY);
          }}
          onPointerUp={() => {
            grab.current = null;
          }}
          onPointerCancel={() => {
            grab.current = null;
          }}
          onKeyDown={(event) => {
            if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
            event.preventDefault();
            setHeight(height + (event.key === "ArrowUp" ? 24 : -24));
          }}
        />
        {timeline}
      </div>
    </div>,
    document.body,
  );
}

export function CameraBar({
  editId,
  name,
  seconds,
  version,
  dirty,
  saving,
  message,
  warnings,
  onWarnings,
  canUndo,
  canRedo,
  onUndo,
  onRedo,
  onSave,
  vertical,
  beforeAfter,
}: {
  editId: string;
  name: string;
  seconds: string;
  version: number;
  dirty: boolean;
  saving: boolean;
  message: EditorMessage;
  warnings: number;
  onWarnings: () => void;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  onSave: () => void;
  /** Only a vertical video can have its «antes y después». */
  vertical: boolean;
  /** The one the cut was last exported with. */
  beforeAfter: BeforeAfter | null;
}) {
  return (
    <header className="col-span-4 flex items-center gap-3 border-b border-bezel bg-console px-3">
      <Link
        href="/edits"
        className="studio-icon text-ink-dim"
        onClick={(event) => {
          if (dirty && !window.confirm("Tenés cambios sin guardar. ¿Salir igual?"))
            event.preventDefault();
        }}
      >
        <ArrowLeft size={16} aria-hidden /> Ediciones
      </Link>
      <span className="h-5 w-px bg-bezel" aria-hidden />
      <div className="flex min-w-0 flex-col">
        <h1 className="truncate text-sm font-semibold text-ink">{name}</h1>
        <p className="truncate text-xs text-ink-faint">
          <span className="timecode">{seconds}</span> s
        </p>
      </div>
      <div className="ml-4 flex items-center gap-0.5">
        <button
          type="button"
          className="studio-icon"
          onClick={onUndo}
          disabled={!canUndo}
          title="Deshacer (Ctrl+Z)"
          aria-label="Deshacer"
        >
          <Undo2 size={16} />
        </button>
        <button
          type="button"
          className="studio-icon"
          onClick={onRedo}
          disabled={!canRedo}
          title="Rehacer (Ctrl+Shift+Z)"
          aria-label="Rehacer"
        >
          <Redo2 size={16} />
        </button>
      </div>
      <div className="ml-auto flex min-w-0 items-center gap-3">
        {message && (
          <p
            role={message.tone === "error" ? "alert" : "status"}
            className={`max-w-md truncate text-xs ${message.tone === "error" ? "text-tally-red" : "text-tally-green"}`}
            title={message.text}
          >
            {message.text}
          </p>
        )}
        {warnings > 0 && (
          <button type="button" className="studio-icon text-tally-amber" onClick={onWarnings}>
            <TriangleAlert size={15} aria-hidden />
            <span className="timecode">{warnings}</span> {warnings === 1 ? "aviso" : "avisos"}
          </button>
        )}
        <span className="shrink-0 text-xs text-ink-faint">
          {dirty ? "Cambios sin guardar" : `Versión ${version}`}
        </span>
        <button
          type="button"
          className="studio-secondary shrink-0"
          onClick={onSave}
          disabled={!dirty || saving}
          title="Guardar (Ctrl+S)"
        >
          {saving ? "Guardando…" : "Guardar"}
        </button>
        <CameraExport editId={editId} dirty={dirty} vertical={vertical} beforeAfter={beforeAfter} />
      </div>
    </header>
  );
}

/** What is not needed at first sight: its title, and the rest when it is opened. */
export function Fold({ title, children }: { title: string; children: ReactNode }) {
  return (
    <details className="group border-t border-bezel pt-3">
      <summary className="flex cursor-pointer list-none items-center gap-2 text-sm text-ink-dim hover:text-ink">
        <ChevronRight size={14} aria-hidden className="transition-transform group-open:rotate-90" />
        {title}
      </summary>
      <div className="flex flex-col gap-4 pt-3">{children}</div>
    </details>
  );
}
