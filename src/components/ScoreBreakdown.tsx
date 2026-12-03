import { ChevronDown } from "lucide-react";
import { scoreBand, type ScorePart } from "@/domain/score";

function tone(score: number | null): string {
  if (score === null) return "text-muted";
  if (scoreBand(score) === "high") return "text-emerald-700 dark:text-emerald-300";
  if (scoreBand(score) === "medium") return "text-amber-700 dark:text-amber-300";
  return "text-red-700 dark:text-red-300";
}

/** Score with its visible breakdown (design rule 2: every number shown has a breakdown). */
export function ScoreBreakdown({
  score,
  parts,
  defaultOpen,
}: {
  score: number | null;
  parts: ScorePart[];
  defaultOpen?: boolean;
}) {
  return (
    <details className="group w-full sm:w-72" open={defaultOpen}>
      <summary
        className="flex cursor-pointer list-none items-center justify-between gap-3 rounded-control bg-surface-2 px-3 py-2 [&::-webkit-details-marker]:hidden"
        title="Merge Likelihood. Click for the breakdown."
      >
        <span className="kicker whitespace-nowrap">Merge likelihood</span>
        <span className="flex items-center gap-2">
          {score === null ? (
            <span className="font-mono text-sm whitespace-nowrap text-muted">pending…</span>
          ) : (
            <span className={`text-3xl leading-none font-bold whitespace-nowrap tabular-nums ${tone(score)}`}>
              {score}
              <span className="ml-1 font-mono text-xs font-medium text-muted">/ 100</span>
            </span>
          )}
          <ChevronDown
            className="size-4 shrink-0 text-muted group-open:rotate-180 motion-safe:transition-transform"
            aria-hidden="true"
          />
        </span>
      </summary>
      {parts.length > 0 && (
        <table className="mt-2 w-full text-left text-xs">
          <caption className="sr-only">Merge Likelihood breakdown</caption>
          <thead>
            <tr className="font-mono text-[0.65rem] tracking-wider text-muted uppercase">
              <th className="py-1 font-medium">Signal · why</th>
              <th className="py-1 text-right font-medium">Points</th>
            </tr>
          </thead>
          <tbody>
            {parts.map((p) => (
              <tr key={p.key} className="border-t border-line align-top">
                <td className="py-1.5 pr-3">
                  <span className="block text-ink">{p.label}</span>
                  <span className={`block ${p.enoughData ? "text-body" : "text-muted italic"}`}>
                    {p.detail}
                  </span>
                </td>
                <td className="py-1.5">
                  <div className="flex items-center justify-end gap-2">
                    <div className="h-1.5 w-16 overflow-hidden rounded-full bg-surface-2" aria-hidden="true">
                      <div
                        className="h-full rounded-full bg-teal"
                        style={{ width: `${p.weight ? Math.min(100, (p.points / p.weight) * 100) : 0}%` }}
                      />
                    </div>
                    <span className="font-mono whitespace-nowrap text-body tabular-nums">
                      {p.points}/{p.weight}
                    </span>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </details>
  );
}
