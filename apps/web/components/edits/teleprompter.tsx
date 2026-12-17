"use client";

// The teleprompter of «Guion para grabar» (ADR 0044, G2): the script full screen, going up by
// itself at the pace of a talk. A tap pauses or goes on, a finger drags it back; the screen does
// not turn off while it is open (Wake Lock). Speed, size and mirror are remembered on this device.
import { spokenSeconds } from "@radev/core";
import { recordingScriptSpoken, type ScriptPart, scriptPartLabels } from "@radev/video";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  PROMPTER_SIZES,
  PROMPTER_SPEEDS,
  prompterPixelsPerSecond,
  prompterSeconds,
  speedLabel,
  step,
} from "@/lib/teleprompter";

const STORAGE_KEY = "radev.teleprompter";
/** Where the line being read sits, from the top (a third: the eyes stay near the camera). */
const READING_LINE = 0.33;
const COUNTDOWN = 3;

type Settings = { speed: number; size: number; mirror: boolean };
const DEFAULTS: Settings = { speed: 1, size: PROMPTER_SIZES[1], mirror: false };

function loadSettings(): Settings {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "{}") as Partial<Settings>;
    return {
      speed: PROMPTER_SPEEDS.some((s) => s === saved.speed)
        ? (saved.speed as number)
        : DEFAULTS.speed,
      size: PROMPTER_SIZES.some((s) => s === saved.size) ? (saved.size as number) : DEFAULTS.size,
      mirror: saved.mirror === true,
    };
  } catch {
    return DEFAULTS;
  }
}

export function Teleprompter({
  parts,
  onClose,
}: {
  parts: readonly ScriptPart[];
  onClose: () => void;
}) {
  const scroller = useRef<HTMLDivElement>(null);
  const position = useRef(0);
  const [settings, setSettings] = useState<Settings>(DEFAULTS);
  const [playing, setPlaying] = useState(false);
  const [countdown, setCountdown] = useState<number | null>(null);
  const [awake, setAwake] = useState<boolean | null>(null);
  const labels = scriptPartLabels(parts);
  const seconds = spokenSeconds(recordingScriptSpoken([...parts]));

  useEffect(() => setSettings(loadSettings()), []);
  const change = (next: Partial<Settings>) =>
    setSettings((current) => {
      const merged = { ...current, ...next };
      localStorage.setItem(STORAGE_KEY, JSON.stringify(merged));
      return merged;
    });

  // The screen stays on while the teleprompter is open (asked again when the page comes back).
  useEffect(() => {
    let lock: WakeLockSentinel | null = null;
    let closed = false;
    const ask = async () => {
      if (!("wakeLock" in navigator) || document.visibilityState !== "visible") return;
      try {
        lock = await navigator.wakeLock.request("screen");
        if (closed) await lock.release();
        else setAwake(true);
      } catch {
        setAwake(false);
      }
    };
    void ask();
    document.addEventListener("visibilitychange", ask);
    return () => {
      closed = true;
      document.removeEventListener("visibilitychange", ask);
      void lock?.release();
    };
  }, []);

  // Moves the text up while playing, at the speed that fits its spoken time.
  useEffect(() => {
    const element = scroller.current;
    if (!playing || !element) return;
    position.current = element.scrollTop;
    const distance = element.scrollHeight - element.clientHeight;
    const perSecond = prompterPixelsPerSecond({
      distance,
      spokenSeconds: seconds,
      speed: settings.speed,
    });
    let last = performance.now();
    let frame = requestAnimationFrame(function move(now) {
      // A finger that moved it wins: go on from where it was left.
      if (Math.abs(element.scrollTop - position.current) > 2) position.current = element.scrollTop;
      position.current = Math.min(distance, position.current + (perSecond * (now - last)) / 1000);
      last = now;
      element.scrollTop = position.current;
      if (position.current >= distance) setPlaying(false);
      else frame = requestAnimationFrame(move);
    });
    return () => cancelAnimationFrame(frame);
  }, [playing, seconds, settings.speed]);

  // 3, 2, 1 before it starts.
  useEffect(() => {
    if (countdown === null) return;
    if (countdown === 0) {
      setCountdown(null);
      setPlaying(true);
      return;
    }
    const timer = setTimeout(() => setCountdown(countdown - 1), 1000);
    return () => clearTimeout(timer);
  }, [countdown]);

  const toggle = useCallback(() => {
    if (countdown !== null) return setCountdown(null);
    if (playing) return setPlaying(false);
    const element = scroller.current;
    const atEnd = element && element.scrollTop >= element.scrollHeight - element.clientHeight - 2;
    if (element && atEnd) element.scrollTop = 0;
    setCountdown(COUNTDOWN);
  }, [countdown, playing]);

  const restart = () => {
    setPlaying(false);
    setCountdown(null);
    if (scroller.current) scroller.current.scrollTop = 0;
  };

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
      else if (event.key === " ") {
        event.preventDefault();
        toggle();
      } else if (event.key === "ArrowUp")
        change({ speed: step(PROMPTER_SPEEDS, settings.speed, 1) });
      else if (event.key === "ArrowDown")
        change({ speed: step(PROMPTER_SPEEDS, settings.speed, -1) });
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Teleprompter"
      className="fixed inset-0 z-50 flex flex-col bg-black text-white"
    >
      {/* The line to read at: the text that crosses it is the one being said. */}
      <div
        aria-hidden
        className="pointer-events-none absolute inset-x-0 z-10 border-y border-white/15 bg-white/5"
        style={{
          top: `calc(${READING_LINE * 100}% - 0.6em)`,
          height: "1.6em",
          fontSize: settings.size,
        }}
      />
      {/* biome-ignore lint/a11y/useKeyWithClickEvents: the keyboard uses Space (the window listener). */}
      {/* biome-ignore lint/a11y/noStaticElementInteractions: a tap anywhere on the text pauses. */}
      <div
        ref={scroller}
        data-testid="prompter-text"
        onClick={toggle}
        className="relative flex-1 overflow-y-auto overscroll-contain"
        style={{ scrollbarWidth: "none" }}
      >
        <div
          className="mx-auto max-w-[34ch] px-6 font-semibold leading-[1.35]"
          style={{
            fontSize: settings.size,
            paddingTop: `${READING_LINE * 100}vh`,
            paddingBottom: `${(1 - READING_LINE) * 100}vh`,
            transform: settings.mirror ? "scaleX(-1)" : undefined,
          }}
        >
          {parts.map((part, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: the parts never move; the place is the part.
            <section key={i} className="mb-[1.2em]">
              <p className="mb-[0.2em] text-[0.35em] font-normal uppercase tracking-widest text-white/40">
                {labels[i]}
              </p>
              <p className="whitespace-pre-line">{part.text.trim()}</p>
            </section>
          ))}
          <p className="text-[0.5em] text-white/40">Fin.</p>
        </div>
      </div>

      {countdown !== null && (
        <div
          aria-live="assertive"
          className="pointer-events-none absolute inset-0 z-20 grid place-items-center bg-black/60 text-[30vw] font-bold leading-none"
        >
          {countdown}
        </div>
      )}

      <div
        className={`flex flex-wrap items-center justify-center gap-2 border-t border-white/15 bg-black/90 px-3 py-2 text-sm transition-opacity ${playing ? "opacity-30" : ""}`}
      >
        <button type="button" className="prompter-button prompter-button-main" onClick={toggle}>
          {playing || countdown !== null ? "Pausa" : "Empezar"}
        </button>
        <button type="button" className="prompter-button" onClick={restart}>
          Al principio
        </button>
        <fieldset className="flex items-center gap-1" aria-label="Velocidad">
          <button
            type="button"
            className="prompter-button"
            aria-label="Más lento"
            onClick={() => change({ speed: step(PROMPTER_SPEEDS, settings.speed, -1) })}
          >
            −
          </button>
          <span className="min-w-[9ch] text-center tabular-nums" data-testid="prompter-speed">
            {speedLabel(settings.speed)} · {prompterSeconds(seconds, settings.speed)} s
          </span>
          <button
            type="button"
            className="prompter-button"
            aria-label="Más rápido"
            onClick={() => change({ speed: step(PROMPTER_SPEEDS, settings.speed, 1) })}
          >
            +
          </button>
        </fieldset>
        <fieldset className="flex items-center gap-1" aria-label="Tamaño de letra">
          <button
            type="button"
            className="prompter-button"
            aria-label="Letra más chica"
            onClick={() => change({ size: step(PROMPTER_SIZES, settings.size, -1) })}
          >
            A−
          </button>
          <button
            type="button"
            className="prompter-button"
            aria-label="Letra más grande"
            onClick={() => change({ size: step(PROMPTER_SIZES, settings.size, 1) })}
          >
            A+
          </button>
        </fieldset>
        <button
          type="button"
          className="prompter-button"
          aria-pressed={settings.mirror}
          onClick={() => change({ mirror: !settings.mirror })}
        >
          Espejo
        </button>
        <button type="button" className="prompter-button" onClick={onClose}>
          Cerrar
        </button>
        {awake === false && (
          <span className="w-full text-center text-xs text-white/50">
            Este navegador no puede dejar la pantalla prendida: subí el tiempo de bloqueo del
            celular.
          </span>
        )}
      </div>
    </div>
  );
}
