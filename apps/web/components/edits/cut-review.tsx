import { type CameraReviewDoc, clock, REVIEW_OFFICE_LABELS, REVIEW_OFFICES } from "@radev/video";

/**
 * What the check of a cut on camera found (ADR 0051), over the editor: what each office said of this
 * cut, and how many times the AI corrected it before. A cut the operator changed since has no report.
 */
export function CutReview({ review }: { review: CameraReviewDoc }) {
  const { done, problems, round } = review;
  const missing = REVIEW_OFFICES.filter((office) => !done.includes(office));
  const corrected = round - 1;
  return (
    <section
      aria-labelledby="review-report-heading"
      className="flex flex-col gap-3 rounded-md border border-bezel bg-panel p-4 text-sm"
    >
      <h3 id="review-report-heading" className="studio-heading">
        Chequeo
      </h3>
      {corrected > 0 && (
        <p className="text-ink-dim">
          La IA corrigió su corte {corrected === 1 ? "una vez" : `${corrected} veces`} antes de
          mostrártelo.
        </p>
      )}
      <ul className="flex flex-col gap-2">
        {done.map((office) => {
          const found = problems.filter((p) => p.office === office);
          return (
            <li key={office} className="flex flex-col gap-1">
              <span className="font-medium text-ink">
                {REVIEW_OFFICE_LABELS[office]}: {found.length === 0 ? "bien" : "para mirar"}
              </span>
              {found.map((p) => (
                <span key={`${p.second}-${p.what}`} className="text-ink">
                  {p.second !== null && (
                    <span className="timecode mr-2 text-xs text-ink-faint">{clock(p.second)}</span>
                  )}
                  {p.what}
                </span>
              ))}
            </li>
          );
        })}
      </ul>
      {missing.length > 0 && (
        <p className="text-tally-amber">
          Sin chequear: {missing.map((office) => REVIEW_OFFICE_LABELS[office]).join(" y ")}. Miralo
          con más atención.
        </p>
      )}
    </section>
  );
}
