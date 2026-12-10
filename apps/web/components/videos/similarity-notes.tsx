import type { SimilarityReport } from "@radev/video";
import Link from "next/link";

/**
 * What this video repeats from the channel's earlier ones (ADR 0038). Only a notice: nothing is
 * blocked, the operator decides whether to return the script or change the title.
 */
export function SimilarityNotes({ report }: { report: SimilarityReport }) {
  if (report.videos.length === 0 && report.channel.length === 0) return null;
  return (
    <section
      aria-labelledby="similarity-heading"
      className="flex flex-col gap-2 border-l border-tally-amber pl-3"
    >
      <h2 id="similarity-heading" className="text-sm font-medium text-tally-amber">
        Se parece a videos anteriores del canal
      </h2>
      <ul className="flex flex-col gap-1.5 text-sm">
        {report.channel.map((line) => (
          <li key={line} className="text-ink">
            {line}
          </li>
        ))}
        {report.videos.map((v) => (
          <li key={v.id} className="text-ink-dim">
            <Link href={`/videos/${v.id}`} className="text-ink underline-offset-2 hover:underline">
              {v.title}
            </Link>
            : {v.reasons.join(", ")}.
          </li>
        ))}
      </ul>
      <p className="text-xs text-ink-faint">
        Solo es un aviso. YouTube no monetiza los canales donde los videos parecen hechos con molde,
        y quien revisa mira el canal entero. Si querés cambiarlo, devolvé el guion (o el video) con
        una nota que diga qué cambiar.
      </p>
    </section>
  );
}
