"use client";

import { ChevronDown } from "lucide-react";
import { useId, useState } from "react";
import { scoreBand, type ScorePart } from "@/domain/score";

function tone(score: number | null): string {
  if (score === null) return "text-muted";
  if (scoreBand(score) === "high") return "text-emerald-700 dark:text-emerald-300";
  if (scoreBand(score) === "medium") return "text-amber-700 dark:text-amber-300";
  return "text-red-700 dark:text-red-300";
}

/**
 * Score with its visible breakdown (design rule 2: every number shown has a breakdown).
 * Renders `display: contents`, so the parent's grid places the toggle and the panel separately:
 * in an issue card the toggle sits top-right and the panel spans the full card width.
 */
export function ScoreBreakdown({
  score,
  parts,
  defaultOpen,
  toggleClassName = "",
  panelClassName = "",
}: {
  score: number | null;
  parts: ScorePart[];
  defaultOpen?: boolean;
  toggleClassName?: string;
  panelClassName?: string;
}) {
  const [open, setOpen] = useState(Boolean(defaultOpen));
  const panelId = useId();
  const canOpen = parts.length > 0;
  return (
    <div className="contents">
      <button
        type="button"
        onClick={() => canOpen && setOpen((o) => !o)}
        aria-expanded={canOpen ? open : undefined}
        aria-controls={canOpen ? panelId : undefined}
        title="Merge Likelihood. Click for the breakdown."
        className={`flex w-full items-center justify-between gap-3 self-start rounded-control bg-surface-2 px-3 py-2 text-left focus-visible:ring-2 focus-visible:ring-brand focus-visible:outline-none ${canOpen ? "cursor-pointer hover:bg-brand-weak" : "cursor-default"} ${toggleClassName}`}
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
          {canOpen && (
            <ChevronDown
              className={`size-4 shrink-0 text-muted motion-safe:transition-transform ${open ? "rotate-180" : ""}`}
              aria-hidden="true"
            />
          )}
        </span>
      </button>
      {canOpen && open && (
        <div
          id={panelId}
          className={`rounded-control border border-line bg-surface px-3 py-2 ${panelClassName}`}
        >
          <table className="w-full text-left text-sm">
            <caption className="sr-only">Merge Likelihood breakdown</caption>
            <thead>
              <tr className="font-mono text-[0.65rem] tracking-wider text-muted uppercase">
                <th className="py-1.5 font-medium">Signal</th>
                <th className="hidden py-1.5 font-medium sm:table-cell">Why</th>
                <th className="py-1.5 text-right font-medium">Points</th>
              </tr>
            </thead>
            <tbody>
              {parts.map((p) => (
                <tr key={p.key} className="border-t border-line align-top">
                  <td className="py-2 pr-4">
                    <span className="block font-medium text-ink sm:whitespace-nowrap">{p.label}</span>
                    <span
                      className={`block text-xs sm:hidden ${p.enoughData ? "text-body" : "text-muted italic"}`}
                    >
                      {p.detail}
                    </span>
                  </td>
                  <td
                    className={`hidden py-2 pr-4 sm:table-cell ${p.enoughData ? "text-body" : "text-muted italic"}`}
                  >
                    {p.detail}
                  </td>
                  <td className="py-2">
                    {p.weight === 0 ? (
                      // Weight 0: the backtest found this signal didn't help (DECISIONS #17); shown, not scored.
                      <span
                        className="block text-right font-mono text-xs whitespace-nowrap text-muted"
                        title="Shown for information. The backtest found it didn't predict merges, so it adds no points."
                      >
                        not counted
                      </span>
                    ) : (
                      <div className="flex items-center justify-end gap-2">
                        <div
                          className="h-1.5 w-16 overflow-hidden rounded-full bg-surface-2 sm:w-24"
                          aria-hidden="true"
                        >
                          <div
                            className="h-full rounded-full bg-teal"
                            style={{ width: `${Math.min(100, (p.points / p.weight) * 100)}%` }}
                          />
                        </div>
                        <span className="w-14 text-right font-mono text-xs whitespace-nowrap text-body tabular-nums">
                          {p.points}/{p.weight}
                        </span>
                      </div>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
