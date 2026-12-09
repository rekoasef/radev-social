"use client";

import {
  EDIT_BRIEF_MAX,
  EDIT_FACTS_MAX,
  EDIT_FORMAT_LABELS,
  EDIT_FORMATS,
  type EditFormat,
  type EditVoiceSource,
} from "@radev/core";
import { Play, Square } from "lucide-react";
import { useActionState, useId, useRef, useState } from "react";
import { createEditAction, type EditActionState } from "@/app/(panel)/edits/actions";

const idle: EditActionState = { status: "idle" };

const VOICE_SOURCES = [
  ["elevenlabs", "Voz de IA", "Una voz de ElevenLabs lee el texto. Se paga recién al pedirla."],
  ["uploaded", "Mi audio", "Subís tu propia locución junto con el material."],
  ["none", "Sin voz", "Solo música y textos en pantalla."],
] as const satisfies readonly (readonly [EditVoiceSource, string, string])[];

export type EditVoiceOption = { id: string; name: string; use: string; previewUrl: string | null };

/** Name, brand, format, voice, what the operator wants and the data: then the upload page. */
export function NewEditForm({
  brands,
  voices,
}: {
  brands: { id: string; name: string; codePrefix: string }[];
  voices: EditVoiceOption[];
}) {
  const [state, action, pending] = useActionState(createEditAction, idle);
  const [format, setFormat] = useState<EditFormat>("9x16");
  const [voiceSource, setVoiceSource] = useState<EditVoiceSource>("elevenlabs");
  const [brief, setBrief] = useState("");
  const [facts, setFacts] = useState("");
  const [playing, setPlaying] = useState<string | null>(null);
  const audio = useRef<HTMLAudioElement>(null);
  const ids = { name: useId(), brief: useId(), facts: useId() };

  function toggle(voice: EditVoiceOption) {
    const player = audio.current;
    if (!player || !voice.previewUrl) return;
    if (playing === voice.id) {
      player.pause();
      setPlaying(null);
      return;
    }
    player.src = voice.previewUrl;
    setPlaying(voice.id);
    player.play().catch(() => setPlaying(null));
  }

  return (
    <form action={action} className="flex flex-col gap-7">
      <div className="flex flex-col gap-2">
        <label htmlFor={ids.name} className="plate-text text-ink-dim">
          Nombre
        </label>
        <input
          id={ids.name}
          name="name"
          required
          maxLength={80}
          placeholder="Ej.: Casa en Ramallo"
          className="console-field w-full text-base"
        />
      </div>

      <div className="flex flex-col gap-2">
        <label htmlFor={ids.brief} className="flex items-baseline justify-between gap-3">
          <span className="plate-text text-ink-dim">Qué querés</span>
          <span className="timecode text-xs text-ink-faint">
            {brief.length}/{EDIT_BRIEF_MAX}
          </span>
        </label>
        <textarea
          id={ids.brief}
          name="brief"
          rows={4}
          required
          lang="es"
          maxLength={EDIT_BRIEF_MAX}
          value={brief}
          onChange={(event) => setBrief(event.target.value)}
          placeholder="Ej.: un aviso para publicitar la casa y el lugar, con voz de publicidad, que invite a reservar un fin de semana."
          className="console-field w-full text-base leading-relaxed"
        />
        <p className="text-sm text-ink-faint">
          Contalo con tus palabras: para quién es, qué tono, qué tiene que pasar al final.
        </p>
      </div>

      <div className="flex flex-col gap-2">
        <label htmlFor={ids.facts} className="flex items-baseline justify-between gap-3">
          <span className="plate-text text-ink-dim">Datos</span>
          <span className="timecode text-xs text-ink-faint">
            {facts.length}/{EDIT_FACTS_MAX}
          </span>
        </label>
        <textarea
          id={ids.facts}
          name="facts"
          rows={4}
          lang="es"
          maxLength={EDIT_FACTS_MAX}
          value={facts}
          onChange={(event) => setFacts(event.target.value)}
          placeholder="Ej.: 2 habitaciones, para 4 personas. Pileta, parrilla, quincho y gimnasio. WhatsApp 336 1234567."
          className="console-field w-full text-base leading-relaxed"
        />
        <p className="text-sm text-ink-faint">
          Precios, comodidades, contacto. Ningún número del video sale de otro lado.
        </p>
      </div>

      <fieldset className="flex flex-col gap-2">
        <legend className="plate-text mb-2 text-ink-dim">Marca</legend>
        <div className="segmented">
          <label>
            <input type="radio" name="brandId" value="" defaultChecked />
            Sin marca
          </label>
          {brands.map((brand) => (
            <label key={brand.id}>
              <input type="radio" name="brandId" value={brand.id} />
              <span className="callsign">{brand.codePrefix}</span>
              {brand.name}
            </label>
          ))}
        </div>
        <p className="text-sm text-ink-faint">
          Con marca, los colores, la tipografía y el logo salen de ella. Sin marca, un estilo neutro
          y podés subir un logo.
        </p>
      </fieldset>

      <fieldset className="flex flex-col gap-2">
        <legend className="plate-text mb-2 text-ink-dim">Formato</legend>
        <div className="segmented">
          {EDIT_FORMATS.map((value) => (
            <label key={value}>
              <input
                type="radio"
                name="format"
                value={value}
                checked={format === value}
                onChange={() => setFormat(value)}
              />
              {EDIT_FORMAT_LABELS[value]}
            </label>
          ))}
        </div>
      </fieldset>

      <fieldset className="flex flex-col gap-2">
        <legend className="plate-text mb-2 text-ink-dim">Voz</legend>
        <div className="segmented">
          {VOICE_SOURCES.map(([value, label]) => (
            <label key={value}>
              <input
                type="radio"
                name="voiceSource"
                value={value}
                checked={voiceSource === value}
                onChange={() => setVoiceSource(value)}
              />
              {label}
            </label>
          ))}
        </div>
        <p className="text-sm text-ink-faint">
          {VOICE_SOURCES.find(([value]) => value === voiceSource)?.[2]}
        </p>
        {voiceSource === "elevenlabs" && (
          <div className="mt-2 grid gap-2 sm:grid-cols-2">
            {voices.map((voice, index) => (
              <div key={voice.id} className="voice-option">
                <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-3 py-2.5">
                  <input
                    type="radio"
                    name="voiceId"
                    value={voice.id}
                    defaultChecked={index === 0}
                    className="accent-ink size-4 shrink-0"
                  />
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-medium text-ink">
                      {voice.name}
                    </span>
                    <span className="block text-xs text-ink-faint">
                      {voice.use === "commercial" ? "Comercial" : "Narrativa"}
                    </span>
                  </span>
                </label>
                {voice.previewUrl && (
                  <button
                    type="button"
                    className="grid size-11 shrink-0 place-items-center rounded-full border border-bezel-strong text-ink-dim hover:text-ink"
                    onClick={() => toggle(voice)}
                    aria-label={`${playing === voice.id ? "Parar" : "Escuchar"} ${voice.name}`}
                  >
                    {playing === voice.id ? (
                      <Square className="size-3.5" aria-hidden="true" />
                    ) : (
                      <Play className="size-3.5" aria-hidden="true" />
                    )}
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
        {/* biome-ignore lint/a11y/useMediaCaption: a short voice sample, there is no text to caption */}
        <audio ref={audio} onEnded={() => setPlaying(null)} />
      </fieldset>

      {state.status === "error" && (
        <p role="alert" className="border-l border-tally-red pl-3 text-sm text-ink">
          {state.message}
        </p>
      )}

      <div className="flex flex-wrap items-center gap-3">
        <button
          type="submit"
          className="console-button console-button-primary"
          disabled={pending || brief.trim().length < 10}
        >
          {pending ? "Creando…" : "Crear y subir el material"}
        </button>
      </div>
    </form>
  );
}
