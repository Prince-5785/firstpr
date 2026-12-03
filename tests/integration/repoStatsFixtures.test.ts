import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { GitHubClient } from "@/lib/github/client";
import { createDiskFetch } from "@/lib/github/diskFetch";
import { createLogger } from "@/lib/logger";
import type { Db } from "@/lib/db/types";
import { computeScore, daysBetween, scoreBand } from "@/domain/score";
import { RepoStatsRepo, type RepoStats } from "@/repositories/repoStats";
import { repoHiddenReason, RepoStatsService } from "@/services/repoStats";
import { createTestDb } from "../helpers/db";

/**
 * Replays real GitHub responses recorded by scripts/record-fixtures.ts for an active repo
 * (expressjs/body-parser), a slow one (date-fns/date-fns) and a dead one (request/request).
 */
const recorded = JSON.parse(readFileSync("tests/fixtures/github/recorded-at.json", "utf8")) as { at: string };
const NOW = new Date(recorded.at);

function scoreOf(s: RepoStats, issueDays: number) {
  return computeScore({
    newcomerMergeRate: s.newcomerMergeRate,
    newcomerSample: s.newcomerPrSample,
    medianFirstResponseHours: s.medianFirstResponseHours,
    daysSinceRepoActivity: s.pushedAt ? daysBetween(s.pushedAt, NOW) : null,
    daysSinceIssueActivity: issueDays,
    hasContributing: s.hasContributing,
    hasLicense: s.hasLicense,
    hasCodeOfConduct: s.hasCoc,
    recentClaim: false,
  }).score;
}

describe("repo stats from recorded GitHub responses", () => {
  let db: Db;
  const stats = new Map<string, RepoStats>();
  beforeAll(async () => {
    db = await createTestDb();
    const svc = new RepoStatsService(
      new RepoStatsRepo(db),
      (async () => new Response(null, { status: 404 })) as unknown as typeof fetch,
      { now: () => NOW },
      createLogger("silent"),
    );
    const gh = new GitHubClient({
      token: "replay",
      fetch: createDiskFetch("tests/fixtures/github", "replay"),
    });
    for (const r of ["expressjs/body-parser", "date-fns/date-fns", "request/request"])
      stats.set(r, (await svc.compute(gh, r)) as RepoStats);
  });
  afterAll(() => db.close());

  it("active repo: responsive maintainers, merges newcomer PRs → above the low band", () => {
    const s = stats.get("expressjs/body-parser")!;
    expect(s.newcomerPrSample).toBeGreaterThanOrEqual(5);
    expect(s.newcomerMergeRate).toBeGreaterThan(0.5);
    expect(s.medianFirstResponseHours).toBeLessThan(48);
    expect(repoHiddenReason(s, NOW)).toBeNull();
    expect(scoreBand(scoreOf(s, 3))).not.toBe("low");
  });

  it("slow repo: newcomer PRs rarely merged → low band, below the active repo", () => {
    const s = stats.get("date-fns/date-fns")!;
    expect(s.newcomerMergeRate).toBeLessThan(0.2);
    const score = scoreOf(s, 3);
    expect(scoreBand(score)).toBe("low");
    expect(score).toBeLessThan(scoreOf(stats.get("expressjs/body-parser")!, 3));
  });

  it("dead repo: no commits in 90+ days → hidden by the hard filter, lowest score", () => {
    const s = stats.get("request/request")!;
    expect(repoHiddenReason(s, NOW)).toBe("inactive");
    expect(s.newcomerPrSample).toBe(0);
    expect(scoreOf(s, 200)).toBeLessThan(scoreOf(stats.get("date-fns/date-fns")!, 3));
  });

  it("persists stats to the cache table", async () => {
    const cached = await new RepoStatsRepo(db).getMany(["EXPRESSJS/body-parser", "request/request"]);
    expect(cached.size).toBe(2);
    expect(cached.get("expressjs/body-parser")?.hasLicense).toBe(true);
  });
});
