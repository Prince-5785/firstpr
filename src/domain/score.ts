/**
 * Merge Likelihood score (SPEC F3). Every signal is normalised to 0–1, multiplied by its weight,
 * and summed to 0–100. The breakdown is always returned so the UI can show it.
 */

export interface ScoreWeights {
  newcomerMergeRate: number;
  responseTime: number;
  repoActivity: number;
  issueFreshness: number;
  communityFiles: number;
  noRecentClaim: number;
}

/** The weights SPEC F3 started with; the backtest's baseline and tuning start point. */
export const SPEC_WEIGHTS: ScoreWeights = {
  newcomerMergeRate: 35,
  responseTime: 25,
  repoActivity: 15,
  issueFreshness: 10,
  communityFiles: 5,
  noRecentClaim: 10,
};

/**
 * Weights the app uses: tuned on the backtest's training split (1,000 issues), rounded.
 * Held-out AUC 0.770 vs 0.727 for SPEC_WEIGHTS. See docs/DECISIONS.md #17.
 */
export const DEFAULT_WEIGHTS: ScoreWeights = {
  newcomerMergeRate: 24,
  responseTime: 25,
  repoActivity: 6,
  issueFreshness: 35,
  communityFiles: 10,
  noRecentClaim: 0,
};

/** Band edges at the training split's score tertiles (DECISIONS #17); 40/70 left the low band empty. */
export const BAND_CUTS: [number, number] = [80, 92];

export const MIN_NEWCOMER_SAMPLE = 5;

export interface ScoreInputs {
  /** Share 0–1 of closed external PRs that were merged; null when unknown. */
  newcomerMergeRate: number | null;
  newcomerSample: number;
  medianFirstResponseHours: number | null;
  daysSinceRepoActivity: number | null;
  daysSinceIssueActivity: number | null;
  hasContributing: boolean;
  hasLicense: boolean;
  hasCodeOfConduct: boolean;
  recentClaim: boolean;
}

export type ScoreKey = keyof ScoreWeights;

export interface ScorePart {
  key: ScoreKey;
  label: string;
  weight: number;
  /** 0–1 */
  value: number;
  points: number;
  detail: string;
  enoughData: boolean;
}

export interface ScoreResult {
  score: number;
  parts: ScorePart[];
}

/** 1 at/below `best`, 0 at/above `worst`, linear in between. */
export function linearDecay(x: number, best: number, worst: number): number {
  if (!Number.isFinite(x)) return 0;
  if (x <= best) return 1;
  if (x >= worst) return 0;
  return (worst - x) / (worst - best);
}

export const normalise = {
  responseHours: (h: number) => linearDecay(h / 24, 2, 30),
  repoActivityDays: (d: number) => linearDecay(d, 7, 90),
  issueFreshnessDays: (d: number) => linearDecay(d, 14, 120),
  community: (contributing: boolean, license: boolean, coc: boolean) =>
    ((contributing ? 3 : 0) + (license ? 1 : 0) + (coc ? 1 : 0)) / 5,
};

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

export function formatDuration(hours: number): string {
  if (hours < 1) return "under an hour";
  if (hours < 48) return `~${Math.round(hours)} h`;
  return `~${round1(hours / 24)} days`;
}

export function computeScore(input: ScoreInputs, weights: ScoreWeights = DEFAULT_WEIGHTS): ScoreResult {
  const parts: ScorePart[] = [];
  const add = (key: ScoreKey, label: string, value: number, detail: string, enoughData = true) => {
    const v = Math.min(1, Math.max(0, value));
    parts.push({
      key,
      label,
      weight: weights[key],
      value: v,
      points: round1(v * weights[key]),
      detail,
      enoughData,
    });
  };

  if (input.newcomerMergeRate === null || input.newcomerSample < MIN_NEWCOMER_SAMPLE) {
    add("newcomerMergeRate", "Newcomer merge rate", 0.5, "not enough data", false);
  } else {
    add(
      "newcomerMergeRate",
      "Newcomer merge rate",
      input.newcomerMergeRate,
      `${Math.round(input.newcomerMergeRate * 100)}% of ${input.newcomerSample} newcomer PRs merged`,
    );
  }

  if (input.medianFirstResponseHours === null) {
    add("responseTime", "Maintainer response time", 0.5, "not enough data", false);
  } else {
    add(
      "responseTime",
      "Maintainer response time",
      normalise.responseHours(input.medianFirstResponseHours),
      `Maintainers reply in ${formatDuration(input.medianFirstResponseHours)}`,
    );
  }

  if (input.daysSinceRepoActivity === null) {
    add("repoActivity", "Repo activity", 0, "no commits found", false);
  } else {
    add(
      "repoActivity",
      "Repo activity",
      normalise.repoActivityDays(input.daysSinceRepoActivity),
      `Last commit ${Math.round(input.daysSinceRepoActivity)} days ago`,
    );
  }

  if (input.daysSinceIssueActivity === null) {
    add("issueFreshness", "Issue freshness", 0.5, "unknown", false);
  } else {
    add(
      "issueFreshness",
      "Issue freshness",
      normalise.issueFreshnessDays(input.daysSinceIssueActivity),
      `Last activity ${Math.round(input.daysSinceIssueActivity)} days ago`,
    );
  }

  const files = [
    input.hasContributing && "CONTRIBUTING",
    input.hasLicense && "license",
    input.hasCodeOfConduct && "code of conduct",
  ].filter(Boolean);
  add(
    "communityFiles",
    "Community files",
    normalise.community(input.hasContributing, input.hasLicense, input.hasCodeOfConduct),
    files.length ? `Has ${files.join(", ")}` : "No CONTRIBUTING, license or code of conduct",
  );

  add(
    "noRecentClaim",
    "No recent claim",
    input.recentClaim ? 0 : 1,
    input.recentClaim
      ? "Someone asked to work on it in the last 14 days"
      : "Nobody claimed it in the last 14 days",
  );

  const score = Math.round(parts.reduce((s, p) => s + p.value * p.weight, 0));
  return { score: Math.min(100, Math.max(0, score)), parts };
}

export function scoreBand(score: number): "low" | "medium" | "high" {
  if (score < BAND_CUTS[0]) return "low";
  if (score < BAND_CUTS[1]) return "medium";
  return "high";
}

export function daysBetween(from: Date | string, to: Date): number {
  return Math.max(0, (to.getTime() - new Date(from).getTime()) / 86_400_000);
}

export function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const s = [...values].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? (s[mid] as number) : ((s[mid - 1] as number) + (s[mid] as number)) / 2;
}
