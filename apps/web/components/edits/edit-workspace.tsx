"use client";

import {
  ArrowLeft,
  Captions,
  Film,
  Flag,
  type LucideIcon,
  Music,
  Redo2,
  RotateCcw,
  Sparkles,
  SunMedium,
  TriangleAlert,
  Type,
  Undo2,
} from "lucide-react";
import Link from "next/link";
import { type PointerEvent, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ColorPanel } from "./color-panel";
import { DiscardEditButton } from "./edit-controls";
import { EditInspector } from "./edit-inspector";
import {
  AiPanel,
  AudioPanel,
  CaptionsPanel,
  EndPanel,
  ExportButton,
  MaterialPanel,
  TextsPanel,
  VersionsPanel,
} from "./edit-panels";
import { EditPlayer } from "./edit-player";
import { EditTimeline } from "./edit-timeline";
import { clock, type Editor, VOICE_LINE } from "./editor-model";

// The editor on a computer (ADR 0037, like CapCut): the whole window, in four zones. On top, the
// bar (back, the name, undo and redo, what is missing, Guardar and Exportar); on the left, the
// tools in tabs; in the middle, the player; on the right, what is selected; underneath, the
// timeline across the whole width. It covers the panel's own bar and navigation while it is open.

type Tool = "material" | "texts" | "audio" | "captions" | "color" | "end" | "ai" | "versions";
const TOOLS: { id: Tool; label: string; icon: LucideIcon }[] = [
  { id: "material", label: "Material", icon: Film },
  { id: "texts", label: "Texto", icon: Type },
  { id: "audio", label: "Audio", icon: Music },
  { id: "captions", label: "Subtítulos", icon: Captions },
  { id: "color", label: "Color", icon: SunMedium },
  { id: "end", label: "Placa", icon: Flag },
  { id: "ai", label: "IA", icon: Sparkles },
  { id: "versions", label: "Versiones", icon: RotateCcw },
];

export function EditWorkspace({ editor }: { editor: Editor }) {
  const [tool, setTool] = useState<Tool | null>("material");
  const [mounted, setMounted] = useState(false);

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

  if (!mounted) return null;
  return createPortal(
    <div
      className="fixed inset-0 z-50 grid bg-console text-ink"
      style={{
        gridTemplateRows: "52px minmax(0, 1fr) clamp(220px, 32vh, 300px)",
        gridTemplateColumns: `64px ${tool ? "300px" : "0px"} minmax(0, 1fr) 320px`,
      }}
    >
      <TopBar editor={editor} />

      <nav
        aria-label="Herramientas"
        className="row-start-2 flex flex-col gap-1 border-r border-bezel bg-panel p-1.5"
      >
        {TOOLS.map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            type="button"
            aria-pressed={tool === id}
            aria-controls="studio-tool"
            onClick={() => setTool((t) => (t === id ? null : id))}
            className="studio-tab"
          >
            <Icon size={18} aria-hidden />
            {label}
          </button>
        ))}
      </nav>

      <section
        id="studio-tool"
        aria-label={TOOLS.find((t) => t.id === tool)?.label}
        className={`row-start-2 min-h-0 overflow-y-auto border-r border-bezel bg-panel ${tool ? "p-4" : "hidden"}`}
      >
        {tool === "material" && <MaterialPanel editor={editor} />}
        {tool === "texts" && <TextsPanel editor={editor} />}
        {tool === "audio" && <AudioPanel editor={editor} />}
        {tool === "captions" && <CaptionsPanel editor={editor} />}
        {tool === "color" && <ColorPanel editor={editor} />}
        {tool === "end" && <EndPanel editor={editor} />}
        {tool === "ai" && <AiPanel editor={editor} />}
        {tool === "versions" && (
          <div className="flex flex-col gap-6">
            <VersionsPanel editor={editor} />
            <div className="border-t border-bezel pt-4">
              <DiscardEditButton editId={editor.editId} />
            </div>
          </div>
        )}
      </section>

      <section
        aria-label="Reproductor"
        className="row-start-2 flex min-h-0 min-w-0 flex-col items-stretch p-4"
      >
        <EditPlayer
          fill
          props={editor.player}
          playerRef={editor.playerRef}
          overlay={<TextHandle editor={editor} />}
        />
      </section>

      <aside
        aria-label="Lo seleccionado"
        className="row-start-2 flex min-h-0 flex-col border-l border-bezel bg-panel"
      >
        <EditInspector editor={editor} />
      </aside>

      <section
        aria-label="Línea de tiempo"
        className="col-span-4 row-start-3 min-h-0 border-t border-bezel bg-panel"
      >
        <EditTimeline editor={editor} />
      </section>
    </div>,
    document.body,
  );
}

function TopBar({ editor }: { editor: Editor }) {
  const { plan, cut, dirty, saving, problems, message } = editor;
  const voice = VOICE_LINE[cut.context.voice][editor.voiceState];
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
        <h1 className="truncate text-sm font-semibold text-ink">{editor.name}</h1>
        <p className="truncate text-xs text-ink-faint">
          <span className="timecode">{plan.scenes.length}</span> escenas ·{" "}
          <span className="timecode">{clock(editor.total)}</span> · versión{" "}
          <span className="timecode">{editor.savedVersion}</span>
          {voice ? ` · ${voice}` : ""}
        </p>
      </div>

      <div className="ml-4 flex items-center gap-0.5">
        <button
          type="button"
          className="studio-icon"
          onClick={editor.undo}
          disabled={!editor.canUndo}
          title="Deshacer (Ctrl+Z)"
          aria-label="Deshacer"
        >
          <Undo2 size={16} />
        </button>
        <button
          type="button"
          className="studio-icon"
          onClick={editor.redo}
          disabled={!editor.canRedo}
          title="Rehacer (Ctrl+Shift+Z)"
          aria-label="Rehacer"
        >
          <Redo2 size={16} />
        </button>
      </div>

      <div className="ml-auto flex items-center gap-3">
        {message && (
          <p
            role={message.tone === "error" ? "alert" : "status"}
            className={`max-w-md truncate text-xs ${message.tone === "error" ? "text-tally-red" : "text-tally-green"}`}
            title={message.text}
          >
            {message.text}
          </p>
        )}
        {problems.length > 0 && <Problems problems={problems} />}
        <span className="text-xs text-ink-faint" aria-live="polite">
          {saving ? "Guardando…" : dirty ? "Sin guardar" : "Guardado"}
        </span>
        <button
          type="button"
          className="studio-secondary"
          onClick={editor.save}
          disabled={!dirty || saving}
          title="Ctrl+S"
        >
          Guardar
        </button>
        <ExportButton editId={editor.editId} dirty={dirty} problems={problems.length} />
      </div>
    </header>
  );
}

/** «⚠ N para resolver»: what stops the export, in a list that opens under it. */
function Problems({ problems }: { problems: string[] }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (event: MouseEvent) => {
      if (!box.current?.contains(event.target as Node)) setOpen(false);
    };
    const onEscape = (event: KeyboardEvent) => event.key === "Escape" && setOpen(false);
    window.addEventListener("mousedown", close);
    window.addEventListener("keydown", onEscape);
    return () => {
      window.removeEventListener("mousedown", close);
      window.removeEventListener("keydown", onEscape);
    };
  }, [open]);
  return (
    <div ref={box} className="relative">
      <button
        type="button"
        className="studio-icon text-tally-amber"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
      >
        <TriangleAlert size={15} aria-hidden />
        <span className="timecode">{problems.length}</span> para resolver
      </button>
      {open && (
        <div className="absolute top-full right-0 z-10 mt-2 w-96 rounded-lg border border-bezel-strong bg-panel-raised p-3 shadow-[0_18px_40px_-12px_rgb(0_0_0/0.7)]">
          <p className="mb-2 text-xs text-ink-dim">Para poder exportar, falta resolver:</p>
          <ul className="flex list-disc flex-col gap-1.5 pl-5 text-sm text-ink">
            {problems.map((problem) => (
              <li key={problem}>{problem}</li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

/** The selected text's handle on the video: drag it to move the text. */
function TextHandle({ editor }: { editor: Editor }) {
  const { scene, selectedTextId } = editor;
  const text = selectedTextId ? scene?.texts?.find((t) => t.id === selectedTextId) : undefined;
  const dragging = useRef(false);
  if (!text || !selectedTextId) return null;
  const move = (event: PointerEvent<HTMLButtonElement>) => {
    if (!dragging.current) return;
    const box = event.currentTarget.parentElement?.getBoundingClientRect();
    if (!box) return;
    const clamp = (n: number) => Math.round(Math.min(1, Math.max(0, n)) * 1000) / 1000;
    const x = clamp((event.clientX - box.left) / box.width);
    const y = clamp((event.clientY - box.top) / box.height);
    editor.changeScene(
      (s) => ({
        ...s,
        texts: (s.texts ?? []).map((t) => (t.id === selectedTextId ? { ...t, x, y } : t)),
      }),
      `move-${selectedTextId}`,
    );
  };
  return (
    <button
      type="button"
      aria-label={`Mover «${text.text}»`}
      className="pointer-events-auto absolute size-5 -translate-x-1/2 -translate-y-1/2 cursor-move rounded-sm border-2 border-black bg-white shadow-lg"
      style={{ left: `${text.x * 100}%`, top: `${text.y * 100}%` }}
      onPointerDown={(event) => {
        event.preventDefault();
        event.currentTarget.setPointerCapture(event.pointerId);
        dragging.current = true;
      }}
      onPointerMove={move}
      onPointerUp={() => {
        dragging.current = false;
      }}
      onPointerCancel={() => {
        dragging.current = false;
      }}
    />
  );
}
