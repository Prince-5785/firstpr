import { scoreBand, type ScorePart } from "@/domain/score";

function tone(score: number | null): string {
  if (score === null) return "text-muted";
  if (scoreBand(score) === "high") return "text-emerald-700 dark:text-emerald-300";
  if (scoreBand(score) === "medium") return "text-amber-700 dark:text-amber-300";
  return "text-red-700 dark:text-red-300";
}

/** Score with its visible breakdown (design rule 2: every number shown has a breakdown). */
export function ScoreBreakdown({ score, parts }: { score: number | null; parts: ScorePart[] }) {
  return (
    <details className="group w-full sm:w-72">
      <summary
        className="flex cursor-pointer list-none items-baseline justify-between gap-3 rounded-control bg-surface-2 px-3 py-2 [&::-webkit-details-marker]:hidden"
        title="Merge Likelihood. Click for the breakdown."
      >
        <span className="kicker">Merge likelihood</span>
        {score === null ? (
          <span className="font-mono text-sm text-muted">score pending…</span>
        ) : (
          <span className={`text-3xl leading-none font-bold tabular-nums ${tone(score)}`}>
            {score}
            <span className="ml-1 font-mono text-xs font-medium text-muted">/ 100</span>
          </span>
        )}
      </summary>
      {parts.length > 0 && (
        <table className="mt-2 w-full text-left text-xs">
          <caption className="sr-only">Merge Likelihood breakdown</caption>
          <thead>
            <tr className="font-mono text-[0.65rem] tracking-wider text-muted uppercase">
              <th className="py-1 font-medium">Signal</th>
              <th className="font-medium">Points</th>
              <th className="font-medium">Why</th>
            </tr>
          </thead>
          <tbody>
            {parts.map((p) => (
              <tr key={p.key} className="border-t border-line align-top">
                <td className="py-1.5 pr-2 text-ink">{p.label}</td>
                <td className="pr-2 py-1.5">
                  <div className="h-1 w-14 overflow-hidden rounded-full bg-surface-2" aria-hidden="true">
                    <div
                      className="h-full rounded-full bg-teal"
                      style={{ width: `${p.weight ? Math.min(100, (p.points / p.weight) * 100) : 0}%` }}
                    />
                  </div>
                  <span className="font-mono tabular-nums text-body">
                    {p.points}/{p.weight}
                  </span>
                </td>
                <td className={`py-1.5 ${p.enoughData ? "text-body" : "text-muted italic"}`}>{p.detail}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </details>
  );
}
