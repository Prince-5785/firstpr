import { scoreBand, type ScorePart } from "@/domain/score";

function tone(score: number | null): string {
  if (score === null) return "bg-zinc-200 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300";
  if (scoreBand(score) === "high")
    return "bg-emerald-100 text-emerald-800 dark:bg-emerald-900 dark:text-emerald-200";
  if (scoreBand(score) === "medium")
    return "bg-amber-100 text-amber-800 dark:bg-amber-900 dark:text-amber-200";
  return "bg-red-100 text-red-800 dark:bg-red-900 dark:text-red-200";
}

/** Score with its visible breakdown (design rule 2: every number shown has a breakdown). */
export function ScoreBreakdown({ score, parts }: { score: number | null; parts: ScorePart[] }) {
  return (
    <details className="group">
      <summary
        className={`badge cursor-pointer list-none text-sm ${tone(score)}`}
        title="Merge Likelihood. Click for the breakdown."
      >
        {score === null ? "score pending" : `${score} / 100`}
      </summary>
      {parts.length > 0 && (
        <table className="mt-2 w-full text-left text-xs">
          <caption className="sr-only">Merge Likelihood breakdown</caption>
          <thead>
            <tr className="text-zinc-500">
              <th className="py-1">Signal</th>
              <th>Points</th>
              <th>Why</th>
            </tr>
          </thead>
          <tbody>
            {parts.map((p) => (
              <tr key={p.key} className="border-t border-zinc-100 dark:border-zinc-800">
                <td className="py-1 pr-2">{p.label}</td>
                <td className="pr-2 tabular-nums">
                  {p.points}/{p.weight}
                </td>
                <td className={p.enoughData ? "" : "text-zinc-500 italic"}>{p.detail}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </details>
  );
}
