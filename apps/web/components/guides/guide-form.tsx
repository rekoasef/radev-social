"use client";

import {
  GUIDE_WORK_INFO,
  GUIDE_WORKS,
  type GuideWork,
  guideLength,
  MAX_GUIDE_CHARS,
  MAX_GUIDE_TITLE_CHARS,
} from "@radev/core";
import { useActionState, useId, useState } from "react";
import {
  createGuideAction,
  type GuideFormState,
  saveGuideAction,
} from "@/app/(panel)/(studio)/guides/actions";
import { DraftGuide } from "@/components/guides/draft-guide";

const idle: GuideFormState = { status: "idle" };

export type GuideFormBrand = { id: string; name: string; codePrefix: string };

/** A guide's title, work, brand and text. New: creates it. With an id: saves it. */
export function GuideForm({
  guideId,
  initial,
  brands,
}: {
  guideId?: string;
  initial: { title: string; work: GuideWork; brandId: string | null; content: string };
  brands: readonly GuideFormBrand[];
}) {
  const [state, action, pending] = useActionState(
    guideId ? saveGuideAction : createGuideAction,
    idle,
  );
  const [work, setWork] = useState<GuideWork>(initial.work);
  const [title, setTitle] = useState(initial.title);
  const [brandId, setBrandId] = useState(initial.brandId ?? "");
  const [content, setContent] = useState(initial.content);
  const [drafting, setDrafting] = useState(false);
  const titleId = useId();
  const workId = useId();
  const textId = useId();
  const length = guideLength(content);
  const over = length > MAX_GUIDE_CHARS;

  return (
    <form action={action} className="flex flex-col gap-5">
      {guideId && <input type="hidden" name="id" value={guideId} />}
      <div className="flex flex-col gap-2">
        <label htmlFor={titleId} className="plate-text text-ink-dim">
          Título
        </label>
        <input
          id={titleId}
          name="title"
          value={title}
          onChange={(event) => setTitle(event.target.value)}
          maxLength={MAX_GUIDE_TITLE_CHARS}
          required
          placeholder="Ej.: Cortes más dinámicos"
          className="console-field w-full text-base"
        />
      </div>

      <div className="flex flex-col gap-2">
        <label htmlFor={workId} className="plate-text text-ink-dim">
          Para qué trabajo
        </label>
        <select
          id={workId}
          name="work"
          value={work}
          onChange={(event) => setWork(event.target.value as GuideWork)}
          className="console-field w-full text-sm"
        >
          {GUIDE_WORKS.map((w) => (
            <option key={w} value={w}>
              {GUIDE_WORK_INFO[w].label}
            </option>
          ))}
        </select>
        <p className="text-sm text-ink-faint">{GUIDE_WORK_INFO[work].hint}</p>
      </div>

      <fieldset className="flex flex-col gap-2">
        <legend className="plate-text mb-2 text-ink-dim">Marca</legend>
        <div className="segmented">
          <label>
            <input
              type="radio"
              name="brandId"
              value=""
              checked={brandId === ""}
              onChange={() => setBrandId("")}
            />
            Todas
          </label>
          {brands.map((brand) => (
            <label key={brand.id}>
              <input
                type="radio"
                name="brandId"
                value={brand.id}
                checked={brandId === brand.id}
                onChange={() => setBrandId(brand.id)}
              />
              <span className="callsign">{brand.codePrefix}</span>
              {brand.name}
            </label>
          ))}
        </div>
        <p className="text-sm text-ink-faint">
          Para todas, la leen también los videos sin marca. Para una, solo los de esa marca.
        </p>
      </fieldset>

      <div className="flex flex-col gap-2">
        <label
          htmlFor={textId}
          className="flex items-baseline justify-between gap-3 text-sm text-ink-dim"
        >
          <span className="plate-text">Qué tiene que hacer y qué no</span>
          <span className={`timecode text-xs ${over ? "text-tally-red" : "text-ink-faint"}`}>
            {length.toLocaleString("es-AR")}/{MAX_GUIDE_CHARS.toLocaleString("es-AR")}
          </span>
        </label>
        <textarea
          id={textId}
          name="content"
          rows={16}
          value={content}
          onChange={(event) => setContent(event.target.value)}
          readOnly={drafting}
          aria-busy={drafting}
          spellCheck
          lang="es"
          placeholder={
            "Ej.:\n- Ninguna toma de más de 3 segundos.\n- Nunca cortes cuando digo el precio.\n- Sin saludos al principio: arrancá con lo más fuerte.\n- Música con energía, nada melancólico."
          }
          className="console-field w-full font-mono text-sm leading-relaxed"
          aria-invalid={over ? true : undefined}
        />
        <p className="text-sm text-ink-faint">
          En frases cortas y concretas. La IA la sigue por encima de su gusto, pero no puede saltear
          las reglas de la plataforma (el formato, los límites, los números). Podés pegar el texto
          de una skill: el encabezado se saca solo.
        </p>
        {!guideId && (
          <DraftGuide
            work={work}
            brandId={brandId}
            text={content}
            onWaiting={setDrafting}
            onDraft={(draft) => {
              setContent(draft.content);
              // A title the operator already wrote stays.
              if (title.trim() === "") setTitle(draft.title);
            }}
            onUndo={setContent}
          />
        )}
      </div>

      <div className="flex flex-wrap items-center gap-4">
        <button
          type="submit"
          className="console-button console-button-primary"
          disabled={pending || drafting || over || content.trim() === ""}
        >
          {pending ? "Guardando…" : guideId ? "Guardar" : "Crear la guía"}
        </button>
        {state.status !== "idle" && (
          <p
            role={state.status === "error" ? "alert" : "status"}
            className={
              state.status === "error"
                ? "border-l border-tally-red pl-3 text-sm text-ink"
                : "border-l border-tally-green pl-3 text-sm text-ink-dim"
            }
          >
            {state.message}
          </p>
        )}
      </div>
    </form>
  );
}
