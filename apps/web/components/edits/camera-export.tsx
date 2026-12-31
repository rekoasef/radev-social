"use client";

import {
  BEFORE_AFTER_CALL_MAX,
  BEFORE_AFTER_TITLE_MAX,
  type BeforeAfter,
  DEFAULT_BEFORE_AFTER,
} from "@radev/video";
import { startTransition, useActionState, useEffect, useId, useRef, useState } from "react";
import { type EditActionState, exportEditAction } from "@/app/(panel)/(studio)/edits/actions";

const idle: EditActionState = { status: "idle" };

/**
 * «Exportar» of an on-camera video: what comes out is chosen right there. Besides the video, the
 * «antes y después»: the recording as it was filmed next to the finished cut.
 */
export function CameraExport({
  editId,
  dirty,
  vertical,
  beforeAfter,
}: {
  editId: string;
  dirty: boolean;
  /** Only a vertical video can have its «antes y después». */
  vertical: boolean;
  /** The one the cut was last exported with. */
  beforeAfter: BeforeAfter | null;
}) {
  const [state, action, pending] = useActionState(exportEditAction, idle);
  const [open, setOpen] = useState(false);
  const [texts, setTexts] = useState(beforeAfter ?? DEFAULT_BEFORE_AFTER);
  const [wanted, setWanted] = useState(beforeAfter !== null);
  const box = useRef<HTMLDivElement>(null);
  const id = useId();

  useEffect(() => {
    if (!open) return;
    const outside = (event: MouseEvent) => {
      if (!box.current?.contains(event.target as Node)) setOpen(false);
    };
    const onEscape = (event: KeyboardEvent) => event.key === "Escape" && setOpen(false);
    window.addEventListener("mousedown", outside);
    window.addEventListener("keydown", onEscape);
    return () => {
      window.removeEventListener("mousedown", outside);
      window.removeEventListener("keydown", onEscape);
    };
  }, [open]);

  const field = (
    key: keyof BeforeAfter,
    name: string,
    label: string,
    max: number,
    placeholder?: string,
  ) => (
    <label className="flex flex-col gap-1 text-xs text-ink-dim">
      {label}
      <input
        name={name}
        value={texts[key] ?? ""}
        maxLength={max}
        required={key !== "call"}
        placeholder={placeholder}
        lang="es"
        onChange={(event) => {
          const { value } = event.currentTarget;
          setTexts((now) => ({ ...now, [key]: value }));
        }}
        className="studio-field h-9 text-sm"
      />
    </label>
  );

  return (
    <div ref={box} className="relative shrink-0">
      <button
        type="button"
        className="studio-primary"
        aria-expanded={open}
        aria-controls={id}
        disabled={dirty || pending}
        title={dirty ? "Guardá tus cambios para exportar." : "Elegí qué exportar"}
        onClick={() => setOpen((now) => !now)}
      >
        {pending ? "Enviando…" : "Exportar"}
      </button>
      {open && !dirty && (
        <form
          id={id}
          // Not `action={action}`: React empties the form after it, and what was chosen would be lost
          // when the export is refused.
          onSubmit={(event) => {
            event.preventDefault();
            const data = new FormData(event.currentTarget);
            startTransition(() => action(data));
          }}
          aria-label="Exportar"
          className="absolute top-full right-0 z-20 mt-2 flex w-80 flex-col gap-3 rounded-lg border border-bezel-strong bg-panel-raised p-4 shadow-[0_18px_40px_-12px_rgb(0_0_0/0.7)]"
        >
          <input type="hidden" name="editId" value={editId} />
          <p className="text-sm text-ink">
            El video final en alta, para mirarlo, aprobarlo y descargarlo.
          </p>
          {vertical && (
            <label className="flex items-start gap-2 text-sm text-ink">
              <input
                type="checkbox"
                name="beforeAfter"
                checked={wanted}
                onChange={(event) => setWanted(event.currentTarget.checked)}
                className="mt-1"
              />
              <span>
                También el antes y después
                <span className="block text-xs text-ink-dim">
                  Otro video: tu grabación sin editar al lado del corte. Suma unos minutos.
                </span>
              </span>
            </label>
          )}
          {vertical && wanted && (
            <>
              {field("top", "beforeAfterTop", "Primera línea", BEFORE_AFTER_TITLE_MAX)}
              {field("bottom", "beforeAfterBottom", "Segunda línea", BEFORE_AFTER_TITLE_MAX)}
              {field(
                "call",
                "beforeAfterCall",
                "Llamado a la acción (opcional)",
                BEFORE_AFTER_CALL_MAX,
                "Ej.: Comentá EDITAR",
              )}
            </>
          )}
          <button type="submit" className="studio-primary justify-center" disabled={pending}>
            {pending ? "Enviando…" : wanted && vertical ? "Exportar los dos" : "Exportar el video"}
          </button>
          {state.status === "error" && (
            <p role="alert" className="text-sm text-tally-red">
              {state.message}
            </p>
          )}
        </form>
      )}
    </div>
  );
}
