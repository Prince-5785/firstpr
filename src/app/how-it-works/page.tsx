import type { Metadata } from "next";
import type { BacktestResults } from "@/backtest/analyze";
import { DEFAULT_WEIGHTS } from "@/domain/score";
import results from "../../../data/backtest-results.json";

export const metadata: Metadata = { title: "How the score works · FirstPR" };

const r = results as unknown as BacktestResults;
const pct = (x: number | null) => (x === null ? "–" : `${Math.round(x * 100)}%`);

const TH = "font-mono text-xs tracking-[0.12em] text-muted uppercase";

const SIGNALS: [keyof typeof DEFAULT_WEIGHTS, string, string][] = [
  [
    "newcomerMergeRate",
    "Newcomer merge rate",
    "Share of PRs from people outside the maintainer team, closed in the last 180 days, that were merged. Fewer than 5 such PRs → neutral 0.5, shown as “not enough data”.",
  ],
  [
    "responseTime",
    "Maintainer response time",
    "Median time until a maintainer (owner, member or collaborator) first comments on or reviews a newcomer PR. ≤ 2 days scores 1, ≥ 30 days scores 0.",
  ],
  [
    "repoActivity",
    "Repo activity",
    "Days since the last push. ≤ 7 days scores 1, ≥ 90 days scores 0 (and such repos are hidden).",
  ],
  [
    "issueFreshness",
    "Issue freshness",
    "Days since the last comment on the issue. ≤ 14 days scores 1, ≥ 120 days scores 0.",
  ],
  ["communityFiles", "Community files", "CONTRIBUTING (3 of 5), license (1), code of conduct (1)."],
  [
    "noRecentClaim",
    "No recent claim",
    "Nobody commented “I’d like to work on this” in the last 14 days. Weight 0: in the backtest it ranked issues worse than chance. Claims still show on the card as a warning.",
  ],
];

/** Score formula + published backtest results (SPEC F3, design rule 2). */
export default function HowItWorksPage() {
  const t = r.test;
  return (
    <article className="prose-sm mx-auto max-w-3xl space-y-6">
      <header>
        <p className="kicker kicker-dot">Method</p>
        <h1 className="mt-3 text-3xl font-bold tracking-tight text-balance text-ink">
          How the Merge Likelihood score works
        </h1>
      </header>
      <p>
        Each signal is normalised to 0–1, multiplied by its weight, and summed to a score from 0 to 100. Every
        card shows this breakdown.
      </p>
      <div className="card overflow-x-auto p-0">
        <table className="w-full text-left text-sm">
          <thead>
            <tr className={TH}>
              <th scope="col" className="px-4 py-3 font-medium">
                Signal
              </th>
              <th scope="col" className="px-2 py-3 font-medium">
                Weight
              </th>
              <th scope="col" className="hidden px-4 py-3 font-medium sm:table-cell">
                How it is measured
              </th>
            </tr>
          </thead>
          <tbody>
            {SIGNALS.map(([k, label, how]) => (
              <tr key={k} className="border-t border-line align-top">
                <td className="px-3 py-3 font-medium text-ink sm:px-4">
                  {label}
                  <span className="mt-1 block font-normal text-muted sm:hidden">{how}</span>
                </td>
                <td className="px-2 py-3 tabular-nums">{DEFAULT_WEIGHTS[k]}</td>
                <td className="hidden px-4 py-3 sm:table-cell">{how}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <h2 className="text-balance text-ink">Hidden before scoring</h2>
      <p>
        Assigned issues, issues with an open linked PR, archived repos, repos with no push in 90 days, and
        repos whose CONTRIBUTING or README says outside PRs are closed.
      </p>

      <h2 className="text-balance text-ink">Does it work? The backtest</h2>
      <p>
        We took {r.totals.issues.toLocaleString("en-US")} beginner issues closed between {r.window.from} and{" "}
        {r.window.to} in {r.totals.repos.toLocaleString("en-US")} repos, computed each issue&apos;s score
        using only data from before it was 3 days old, and checked whether a PR by a non-maintainer fixed it.
        Weights were tuned on 70% of repos; the numbers below come from the other{" "}
        {t.defaultWeights.repos.toLocaleString("en-US")} repos (
        {t.defaultWeights.issues.toLocaleString("en-US")} issues).
      </p>
      <div className="card overflow-x-auto p-0">
        <table className="w-full text-left text-sm">
          <caption className="px-4 pt-4 pb-2 text-left text-sm text-muted">
            Test split, the weights above · baseline merge rate{" "}
            <span className="tabular-nums">{pct(t.appWeights.mergeRate)}</span>
          </caption>
          <thead>
            <tr className={TH}>
              <th scope="col" className="px-4 py-3 font-medium">
                Score band
              </th>
              <th scope="col" className="px-2 py-3 font-medium">
                Issues
              </th>
              <th scope="col" className="px-4 py-3 font-medium">
                Merged by a newcomer
              </th>
            </tr>
          </thead>
          <tbody>
            {t.appWeights.bands.map((b) => (
              <tr key={b.label} className="border-t border-line">
                <td className="px-4 py-3 text-ink">{b.label}</td>
                <td className="px-2 py-3 tabular-nums">{b.issues.toLocaleString("en-US")}</td>
                <td className="px-4 py-3">
                  <div className="flex items-center gap-3">
                    <span className="w-10 tabular-nums">{pct(b.rate)}</span>
                    <span
                      aria-hidden
                      className="hidden h-2 flex-1 sm:block overflow-hidden rounded-full bg-surface-2"
                    >
                      <span
                        className="block h-full rounded-full bg-teal"
                        style={{ width: `${Math.round((b.rate ?? 0) * 100)}%` }}
                      />
                    </span>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <ul className="card list-none space-y-2 text-sm">
        <li>
          AUC of the score: <strong>{t.appWeights.auc?.toFixed(3) ?? "–"}</strong> (0.5 = random, 1 = perfect
          ranking).
        </li>
        <li>
          AUC of ranking by stars alone: <strong>{t.starsAuc?.toFixed(3) ?? "–"}</strong>.
        </li>
        <li>
          AUC with the weights the spec started with:{" "}
          <strong>{t.defaultWeights.auc?.toFixed(3) ?? "–"}</strong>. The weights above were tuned on the
          training repos only, then rounded.
        </li>
        <li>Score bands are the bottom, middle and top third of training-split scores.</li>
      </ul>
      <p className="text-sm">
        Full method, single-signal results and known limitations are in <code>docs/BACKTEST.md</code> in the
        repository, and the raw data is in <code>data/backtest.csv</code>. Re-run it with{" "}
        <code>npm run backtest</code>.
      </p>
    </article>
  );
}
