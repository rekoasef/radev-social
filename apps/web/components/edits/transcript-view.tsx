import type { EditTranscriptDoc } from "@radev/video";
import { clock, partIndexAt, recordingParts } from "@radev/video";

/**
 * What Whisper heard in the recordings, phrase by phrase (ADR 0037, C1), each with its own seconds.
 * Only to read.
 */
export function TranscriptView({ transcript }: { transcript: EditTranscriptDoc }) {
  const parts = recordingParts(transcript);
  return (
    <ol className="divide-y divide-bezel rounded-md border border-bezel bg-panel">
      {transcript.phrases.map((phrase) => {
        const part = parts[partIndexAt(parts, phrase.start)];
        return (
          <li
            key={phrase.start}
            className="grid grid-cols-[3.5rem_minmax(0,1fr)] gap-3 px-4 py-2.5 text-sm"
          >
            <span className="timecode text-xs leading-5 text-ink-faint">
              {parts.length > 1 && `${part?.ref} · `}
              {clock(phrase.start - (part?.from ?? 0))}
            </span>
            {phrase.words.length > 0 ? (
              <span className="text-ink">{phrase.words.map((w) => w.word).join(" ")}</span>
            ) : (
              <span className="text-ink-faint">Sonido sin palabras: un ruido o un arranque</span>
            )}
          </li>
        );
      })}
    </ol>
  );
}
