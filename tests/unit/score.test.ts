import { describe, expect, it } from "vitest";
import {
  computeScore,
  daysBetween,
  BAND_CUTS,
  DEFAULT_WEIGHTS,
  SPEC_WEIGHTS,
  formatDuration,
  linearDecay,
  median,
  normalise,
  scoreBand,
  type ScoreInputs,
} from "@/domain/score";

const base: ScoreInputs = {
  newcomerMergeRate: 0.8,
  newcomerSample: 20,
  medianFirstResponseHours: 24,
  daysSinceRepoActivity: 3,
  daysSinceIssueActivity: 5,
  hasContributing: true,
  hasLicense: true,
  hasCodeOfConduct: true,
  recentClaim: false,
};

describe("linearDecay", () => {
  it("is 1 at or below best and 0 at or above worst", () => {
    expect(linearDecay(0, 2, 30)).toBe(1);
    expect(linearDecay(2, 2, 30)).toBe(1);
    expect(linearDecay(30, 2, 30)).toBe(0);
    expect(linearDecay(500, 2, 30)).toBe(0);
  });
  it("is linear in between", () => {
    expect(linearDecay(16, 2, 30)).toBeCloseTo(0.5);
  });
  it("treats non-finite input as worst", () => {
    expect(linearDecay(Number.NaN, 2, 30)).toBe(0);
    expect(linearDecay(Number.POSITIVE_INFINITY, 2, 30)).toBe(0);
  });
});

describe("normalise", () => {
  it("response time: ≤2 days → 1, ≥30 days → 0", () => {
    expect(normalise.responseHours(48)).toBe(1);
    expect(normalise.responseHours(30 * 24)).toBe(0);
  });
  it("repo activity: ≤7 → 1, ≥90 → 0", () => {
    expect(normalise.repoActivityDays(7)).toBe(1);
    expect(normalise.repoActivityDays(90)).toBe(0);
  });
  it("issue freshness: ≤14 → 1, ≥120 → 0", () => {
    expect(normalise.issueFreshnessDays(14)).toBe(1);
    expect(normalise.issueFreshnessDays(120)).toBe(0);
  });
  it("community files weigh CONTRIBUTING 3, license 1, CoC 1", () => {
    expect(normalise.community(true, false, false)).toBeCloseTo(0.6);
    expect(normalise.community(false, true, true)).toBeCloseTo(0.4);
    expect(normalise.community(false, false, false)).toBe(0);
  });
});

describe("computeScore", () => {
  it("weights sum to 100", () => {
    expect(Object.values(DEFAULT_WEIGHTS).reduce((a, b) => a + b, 0)).toBe(100);
  });

  it("gives a perfect repo 100 minus the merge-rate gap", () => {
    const r = computeScore({ ...base, newcomerMergeRate: 1 });
    expect(r.score).toBe(100);
    expect(r.parts).toHaveLength(6);
  });

  it("always returns a breakdown whose points sum to the score", () => {
    const r = computeScore(base);
    const sum = r.parts.reduce((s, p) => s + p.value * p.weight, 0);
    expect(r.score).toBe(Math.round(sum));
    expect(r.parts.find((p) => p.key === "responseTime")?.detail).toContain("Maintainers reply in");
    expect(r.parts.find((p) => p.key === "newcomerMergeRate")?.detail).toBe("80% of 20 newcomer PRs merged");
  });

  it("uses neutral 0.5 and 'not enough data' when fewer than 5 newcomer PRs", () => {
    const r = computeScore({ ...base, newcomerMergeRate: 1, newcomerSample: 4 });
    const p = r.parts.find((x) => x.key === "newcomerMergeRate");
    expect(p?.value).toBe(0.5);
    expect(p?.detail).toBe("not enough data");
    expect(p?.enoughData).toBe(false);
  });

  it("handles a repo with no data at all (0 PRs, no commits, unknown activity)", () => {
    const r = computeScore({
      newcomerMergeRate: null,
      newcomerSample: 0,
      medianFirstResponseHours: null,
      daysSinceRepoActivity: null,
      daysSinceIssueActivity: null,
      hasContributing: false,
      hasLicense: false,
      hasCodeOfConduct: false,
      recentClaim: true,
    });
    // 0.5*24 + 0.5*25 + 0 + 0.5*35 + 0 + 0
    expect(r.score).toBe(42);
    expect(r.parts.find((p) => p.key === "repoActivity")?.detail).toBe("no commits found");
  });

  it("scores a very old, dead repo low", () => {
    const r = computeScore({
      ...base,
      newcomerMergeRate: 0,
      medianFirstResponseHours: 2000,
      daysSinceRepoActivity: 900,
      daysSinceIssueActivity: 400,
      recentClaim: true,
    });
    expect(r.score).toBeLessThanOrEqual(10);
    expect(scoreBand(r.score)).toBe("low");
  });

  it("penalises a recent claim by its full weight", () => {
    const a = computeScore(base, SPEC_WEIGHTS).score;
    const b = computeScore({ ...base, recentClaim: true }, SPEC_WEIGHTS).score;
    expect(a - b).toBe(SPEC_WEIGHTS.noRecentClaim);
    // The backtest gave the claim signal weight 0 in the app (DECISIONS #17).
    expect(computeScore({ ...base, recentClaim: true }).score).toBe(computeScore(base).score);
  });

  it("accepts custom weights", () => {
    const w = { ...DEFAULT_WEIGHTS, noRecentClaim: 0, newcomerMergeRate: 45 };
    expect(computeScore({ ...base, newcomerMergeRate: 1 }, w).score).toBe(100);
  });

  it("clamps out-of-range signals", () => {
    const r = computeScore({ ...base, newcomerMergeRate: 1.7 });
    expect(r.parts[0]?.value).toBe(1);
  });
});

describe("helpers", () => {
  it("scoreBand edges", () => {
    expect(scoreBand(BAND_CUTS[0] - 1)).toBe("low");
    expect(scoreBand(BAND_CUTS[0])).toBe("medium");
    expect(scoreBand(BAND_CUTS[1] - 1)).toBe("medium");
    expect(scoreBand(BAND_CUTS[1])).toBe("high");
  });
  it("median of odd, even and empty lists", () => {
    expect(median([3, 1, 2])).toBe(2);
    expect(median([4, 1, 2, 3])).toBe(2.5);
    expect(median([])).toBeNull();
  });
  it("formatDuration", () => {
    expect(formatDuration(0.5)).toBe("under an hour");
    expect(formatDuration(10)).toBe("~10 h");
    expect(formatDuration(36)).toBe("~36 h");
    expect(formatDuration(72)).toBe("~3 days");
  });
  it("daysBetween never goes negative", () => {
    const now = new Date("2026-01-10T00:00:00Z");
    expect(daysBetween("2026-01-01T00:00:00Z", now)).toBe(9);
    expect(daysBetween("2026-02-01T00:00:00Z", now)).toBe(0);
  });
});
