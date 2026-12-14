import type { EditTranscriptDoc } from "@radev/video";
import { clock } from "@radev/video";

/** What Whisper heard in the recording, phrase by phrase (ADR 0037, C1). Only to read, for now. */
export function TranscriptView({ transcript }: { transcript: EditTranscriptDoc }) {
  return (
    <ol className="divide-y divide-bezel rounded-md border border-bezel bg-panel">
      {transcript.phrases.map((phrase) => (
        <li
          key={phrase.start}
          className="grid grid-cols-[3.5rem_minmax(0,1fr)] gap-3 px-4 py-2.5 text-sm"
        >
          <span className="timecode text-xs leading-5 text-ink-faint">{clock(phrase.start)}</span>
          {phrase.words.length > 0 ? (
            <span className="text-ink">{phrase.words.map((w) => w.word).join(" ")}</span>
          ) : (
            <span className="text-ink-faint">Sonido sin palabras: un ruido o un arranque</span>
          )}
        </li>
      ))}
    </ol>
  );
}
