import { auc, bandRates, splitByRepo, type Band } from "../domain/metrics";
import {
  computeScore,
  BAND_CUTS,
  DEFAULT_WEIGHTS,
  SPEC_WEIGHTS,
  type ScoreInputs,
  type ScoreKey,
  type ScoreWeights,
} from "../domain/score";

export interface BacktestRow {
  issueUrl: string;
  repo: string;
  t: string;
  stars: number;
  inputs: ScoreInputs;
  label: 0 | 1;
  /** A recent claim exists and every claimer had no PR in the repo before t (experiment input). */
  claimByFirstTimer?: boolean;
}

export interface SplitReport {
  issues: number;
  repos: number;
  mergeRate: number;
  bands: Band[];
  auc: number | null;
}

export interface BacktestResults {
  generatedAt: string;
  window: { from: string; to: string; perRepo?: number };
  totals: { issues: number; repos: number; merged: number; mergeRate: number };
  test: {
    defaultWeights: SplitReport;
    tunedWeights: SplitReport;
    starsAuc: number | null;
    /** The rounded weights the app ships (DEFAULT_WEIGHTS). */
    appWeights: SplitReport;
    signalAuc: Record<ScoreKey, number | null>;
  };
  train: { defaultAuc: number | null; tunedAuc: number | null; issues: number; repos: number };
  defaultWeights: ScoreWeights;
  tunedWeights: ScoreWeights;
  /** One change at a time on top of the tuned weights, all on the test split. */
  experiments: Experiments;
}

export interface Experiments {
  /** Count a claim only when every claimer had no PR in the repo before t. */
  claimByFirstTimer: {
    claims: number;
    firstTimerClaims: number;
    signalAucBefore: number | null;
    signalAucAfter: number | null;
    scoreAucBefore: number | null;
    scoreAucAfter: number | null;
  };
  /** log10(stars) as an extra signal, its weight tuned on the training split. */
  logStars: { weight: number; aucBefore: number | null; aucAfter: number | null };
  /** Band cut points at the training split's score tertiles instead of 40/70. */
  percentileBands: { cuts: [number, number]; before: Band[]; after: Band[] };
}

const KEYS = Object.keys(SPEC_WEIGHTS) as ScoreKey[];

export function scoreRows(rows: BacktestRow[], w: ScoreWeights): number[] {
  return rows.map((r) => computeScore(r.inputs, w).score);
}

export function aucFor(rows: BacktestRow[], w: ScoreWeights): number | null {
  return auc(
    scoreRows(rows, w),
    rows.map((r) => r.label),
  );
}

function normaliseWeights(w: ScoreWeights): ScoreWeights {
  const total = KEYS.reduce((s, k) => s + w[k], 0);
  if (total === 0) return { ...SPEC_WEIGHTS };
  const out = { ...w };
  for (const k of KEYS) out[k] = Math.round((w[k] / total) * 1000) / 10;
  return out;
}

/** Coordinate ascent over each weight on the training split only; weights stay summing to 100. */
export function tuneWeights(
  train: BacktestRow[],
  start: ScoreWeights = SPEC_WEIGHTS,
  grid = [0, 5, 10, 15, 25, 35, 50],
  passes = 3,
): ScoreWeights {
  let best = { ...start };
  let bestAuc = aucFor(train, best) ?? 0;
  for (let p = 0; p < passes; p++) {
    let improved = false;
    for (const k of KEYS) {
      for (const v of grid) {
        const cand = normaliseWeights({ ...best, [k]: v });
        const a = aucFor(train, cand) ?? 0;
        if (a > bestAuc + 1e-9) {
          best = cand;
          bestAuc = a;
          improved = true;
        }
      }
    }
    if (!improved) break;
  }
  return best;
}

function report(rows: BacktestRow[], w: ScoreWeights): SplitReport {
  const scores = scoreRows(rows, w);
  return {
    issues: rows.length,
    repos: new Set(rows.map((r) => r.repo)).size,
    mergeRate: rows.length ? rows.filter((r) => r.label).length / rows.length : 0,
    bands: bandRates(rows.map((r, i) => ({ score: scores[i] as number, label: r.label }))),
    auc: auc(
      scores,
      rows.map((r) => r.label),
    ),
  };
}

/** Single-signal AUC: how well each signal alone ranks issues (all weight on one key). */
export function signalAuc(rows: BacktestRow[]): Record<ScoreKey, number | null> {
  const out = {} as Record<ScoreKey, number | null>;
  for (const k of KEYS) {
    const w = Object.fromEntries(KEYS.map((x) => [x, x === k ? 100 : 0])) as unknown as ScoreWeights;
    out[k] = aucFor(rows, w);
  }
  return out;
}

/** 0 at 0 stars, 1 at 100k+ stars, log scale. */
export const normaliseStars = (stars: number) => Math.min(1, Math.log10(Math.max(0, stars) + 1) / 5);

/** Score with `weight` points moved to log(stars). */
export function scoresWithStars(
  rows: BacktestRow[],
  weight: number,
  w: ScoreWeights = SPEC_WEIGHTS,
): number[] {
  return scoreRows(rows, w).map(
    (s, i) => (s * (100 - weight)) / 100 + weight * normaliseStars((rows[i] as BacktestRow).stars),
  );
}

const labels = (rows: BacktestRow[]) => rows.map((r) => r.label);

/** Score quantile cut points (rounded), used as band edges. */
export function tertileCuts(scores: number[]): [number, number] {
  const s = [...scores].sort((a, b) => a - b);
  const q = (p: number) => Math.round(s[Math.min(s.length - 1, Math.floor(p * s.length))] ?? 0);
  return [q(1 / 3), q(2 / 3)];
}

export function experiments(
  train: BacktestRow[],
  test: BacktestRow[],
  base: ScoreWeights = SPEC_WEIGHTS,
): Experiments {
  const asFirstTimer = (rows: BacktestRow[]) =>
    rows.map((r) => ({ ...r, inputs: { ...r.inputs, recentClaim: r.claimByFirstTimer ?? false } }));
  const firstTimer = asFirstTimer(test);
  // A changed signal gets its weights re-tuned on train; otherwise a weight-0 claim can't show any effect.
  const firstTimerWeights = tuneWeights(asFirstTimer(train), base);
  const claimOnly = Object.fromEntries(
    KEYS.map((k) => [k, k === "noRecentClaim" ? 100 : 0]),
  ) as unknown as ScoreWeights;

  let bestWeight = 0;
  let bestTrain = auc(scoresWithStars(train, 0, base), labels(train)) ?? 0;
  for (const wStars of [5, 10, 15, 20, 25, 30]) {
    const a = auc(scoresWithStars(train, wStars, base), labels(train)) ?? 0;
    if (a > bestTrain + 1e-9) [bestWeight, bestTrain] = [wStars, a];
  }

  const cuts = tertileCuts(scoreRows(train, base));
  const testScored = scoreRows(test, base).map((score, i) => ({
    score,
    label: (test[i] as BacktestRow).label,
  }));
  return {
    claimByFirstTimer: {
      claims: test.filter((r) => r.inputs.recentClaim).length,
      firstTimerClaims: test.filter((r) => r.claimByFirstTimer).length,
      signalAucBefore: aucFor(test, claimOnly),
      signalAucAfter: aucFor(firstTimer, claimOnly),
      scoreAucBefore: aucFor(test, base),
      scoreAucAfter: aucFor(firstTimer, firstTimerWeights),
    },
    logStars: {
      weight: bestWeight,
      aucBefore: aucFor(test, base),
      aucAfter: auc(scoresWithStars(test, bestWeight, base), labels(test)),
    },
    percentileBands: {
      cuts,
      before: bandRates(testScored, [
        [0, 40],
        [40, 70],
        [70, 101],
      ]),
      after: bandRates(testScored, [
        [0, cuts[0]],
        [cuts[0], cuts[1]],
        [cuts[1], 101],
      ]),
    },
  };
}

export function analyse(
  rows: BacktestRow[],
  window: { from: string; to: string; perRepo?: number },
  now: Date,
): BacktestResults {
  const { train, test } = splitByRepo(rows);
  const tuned = tuneWeights(train);
  const merged = rows.filter((r) => r.label).length;
  return {
    generatedAt: now.toISOString(),
    window,
    totals: {
      issues: rows.length,
      repos: new Set(rows.map((r) => r.repo)).size,
      merged,
      mergeRate: rows.length ? merged / rows.length : 0,
    },
    test: {
      defaultWeights: report(test, SPEC_WEIGHTS),
      tunedWeights: report(test, tuned),
      starsAuc: auc(
        test.map((r) => r.stars),
        test.map((r) => r.label),
      ),
      appWeights: report(test, DEFAULT_WEIGHTS),
      signalAuc: signalAuc(test),
    },
    train: {
      defaultAuc: aucFor(train, SPEC_WEIGHTS),
      tunedAuc: aucFor(train, tuned),
      issues: train.length,
      repos: new Set(train.map((r) => r.repo)).size,
    },
    defaultWeights: { ...SPEC_WEIGHTS },
    tunedWeights: tuned,
    experiments: experiments(train, test, tuned),
  };
}

/** "yes" only when the test-split AUC improves by at least 0.005 (smaller changes are noise at this size). */
export function keep(before: number | null, after: number | null): string {
  if (before === null || after === null) return "no (not enough data)";
  return after - before >= 0.005 ? "yes" : "no";
}

const pct = (x: number | null) => (x === null ? "–" : `${Math.round(x * 100)}%`);
const num = (x: number | null) => (x === null ? "–" : x.toFixed(3));

export function bandsTable(bands: Band[]): string {
  return [
    "| Score band | Issues | Merged by newcomer |",
    "|---|---|---|",
    ...bands.map((b) => `| ${b.label} | ${b.issues} | ${pct(b.rate)} |`),
  ].join("\n");
}

export function toMarkdown(r: BacktestResults, notes: string[] = []): string {
  const t = r.test;
  const weightsRow = (w: ScoreWeights) => KEYS.map((k) => w[k]).join(" | ");
  return `# Score backtest

Generated ${r.generatedAt.slice(0, 10)} by \`npm run backtest\`. Raw data: \`data/backtest.csv\`.

**Question:** if FirstPR had existed a few months ago, would high-score issues have been merged more often?

## Method

- Closed beginner issues (\`label:"good first issue"\`, closed ${r.window.from}..${r.window.to}) across 8 languages, at most ${r.window.perRepo ?? 5} per repo.
- For each issue, \`t = created_at + 3 days\`. Every score input uses only data from before \`t\` (PRs closed in the 180 days before \`t\`, comments and reviews dated before \`t\`, the last commit before \`t\`). A guard throws if any input timestamp is at or after \`t\`.
- Outcome = 1 when a PR in the same repo that references the issue was merged and its author was not OWNER/MEMBER/COLLABORATOR.
- Issues already closed before \`t\` are dropped (a user would never have seen them).
- Split 70/30 **by repo**. Weights were tuned on the 70% only; every number below is from the 30% test repos.

## Results (test split: ${t.defaultWeights.issues} issues, ${t.defaultWeights.repos} repos)

Overall newcomer merge rate (baseline): **${pct(t.defaultWeights.mergeRate)}**

### Spec weights

${bandsTable(t.defaultWeights.bands)}

AUC: **${num(t.defaultWeights.auc)}**

### Weights tuned on the training split

${bandsTable(t.tunedWeights.bands)}

AUC: **${num(t.tunedWeights.auc)}** (train AUC ${num(r.train.defaultAuc)} → ${num(r.train.tunedAuc)})

### Baselines and single signals (test split)

| Ranking by | AUC |
|---|---|
| Stars alone | ${num(t.starsAuc)} |
${KEYS.map((k) => `| ${k} alone | ${num(t.signalAuc[k])} |`).join("\n")}
| Full score (spec weights) | ${num(t.defaultWeights.auc)} |
| Full score (tuned weights) | ${num(t.tunedWeights.auc)} |
| Full score (app weights: tuned, rounded; \`src/domain/score.ts\`) | ${num(t.appWeights.auc)} |

### Weights

| | ${KEYS.join(" | ")} |
|---|${KEYS.map(() => "---").join("|")}|
| Spec | ${weightsRow(r.defaultWeights)} |
| Tuned | ${weightsRow(r.tunedWeights)} |
| App | ${weightsRow(DEFAULT_WEIGHTS)} |

## Experiments (one change at a time, test split)

Each row changes one thing on top of the tuned weights. A changed signal gets its weights re-tuned on the training split.

| Change | Before | After | Kept? |
|---|---|---|---|
| Claim signal counts only first-time claimers (no PR in the repo before \`t\`): ${r.experiments.claimByFirstTimer.firstTimerClaims} of ${r.experiments.claimByFirstTimer.claims} claimed issues | claim-signal AUC ${num(r.experiments.claimByFirstTimer.signalAucBefore)}, score AUC ${num(r.experiments.claimByFirstTimer.scoreAucBefore)} | claim-signal AUC ${num(r.experiments.claimByFirstTimer.signalAucAfter)}, score AUC ${num(r.experiments.claimByFirstTimer.scoreAucAfter)} | ${keep(r.experiments.claimByFirstTimer.scoreAucBefore, r.experiments.claimByFirstTimer.scoreAucAfter)} |
| Add log10(stars) as a signal (weight ${r.experiments.logStars.weight}, tuned on train) | score AUC ${num(r.experiments.logStars.aucBefore)} | score AUC ${num(r.experiments.logStars.aucAfter)} | ${r.experiments.logStars.weight === 0 ? "no (weight 0 on train)" : keep(r.experiments.logStars.aucBefore, r.experiments.logStars.aucAfter)} |

**Band cut points.** The old 40 / 70 edges (tuned score, test split):

${bandsTable(r.experiments.percentileBands.before)}

Edges at the training split's tertiles (${r.experiments.percentileBands.cuts[0]} / ${r.experiments.percentileBands.cuts[1]}). The app's \`BAND_CUTS\` are ${BAND_CUTS[0]} / ${BAND_CUTS[1]}, and the result tables above use them:

${bandsTable(r.experiments.percentileBands.after)}

## Totals

${r.totals.issues} issues from ${r.totals.repos} repos; ${r.totals.merged} (${pct(r.totals.mergeRate)}) were fixed by a merged newcomer PR.
${notes.map((n) => `\n${n}`).join("\n")}

## Known limitations

- Community files (CONTRIBUTING, license, code of conduct) and star counts use today's values: GitHub has no history API for them.
- \`author_association\` is reported as of today, so a first-timer whose PR was merged now shows as CONTRIBUTOR. Newcomer = anyone who is not OWNER/MEMBER/COLLABORATOR.
- Repo signals are computed once per repo at the earliest \`t\` among its sampled issues, which is before every issue's own \`t\`.
- The timeline API returns the first 100 events per issue.
- Only PRs that cross-reference the issue count as fixes; fixes that never mention the issue are labelled 0.
`;
}
