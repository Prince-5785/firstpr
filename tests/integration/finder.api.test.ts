import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { GET as getIssues } from "@/app/api/issues/route";
import { GET as getRepoStats } from "@/app/api/repo-stats/[owner]/[repo]/route";
import { GET as getStatus } from "@/app/api/issue-status/[owner]/[repo]/[n]/route";
import type { Db } from "@/lib/db/types";
import { FINDER_SYNC_REPOS, SEARCH_TTL_MS, STALE_SEARCH_MS, type FinderResult } from "@/services/finder";
import { buildTestContainer, params, req, signIn, type TestEnv } from "../helpers/container";
import { createTestDb, resetDb } from "../helpers/db";
import { finderScenario, issueRoute, repoRoutes, timelineRoute } from "../helpers/scenario";
import { ghIssue } from "../helpers/factories";

let db: Db;
let env: TestEnv;

beforeAll(async () => {
  db = await createTestDb();
});
afterAll(() => db.close());
beforeEach(async () => {
  await resetDb(db);
  env = buildTestContainer(db, finderScenario().routes);
});

async function find(query = "tab=all"): Promise<FinderResult> {
  const res = await getIssues(req(`/api/issues?${query}`));
  expect(res.status).toBe(200);
  return res.json();
}

describe("GET /api/issues (SPEC F2)", () => {
  it("requires sign-in", async () => {
    const res = await getIssues(req("/api/issues"));
    expect(res.status).toBe(401);
    expect((await res.json()).error.code).toBe("unauthorized");
  });

  it("shows only available issues: hides assigned, linked-PR, inactive, archived and PR-restricted repos", async () => {
    await signIn(env);
    const r = await find();
    const urls = r.issues.map((i) => i.url);
    expect(urls).toContain("https://github.com/good/repo/issues/1");
    expect(urls).toContain("https://github.com/good/repo/issues/4");
    expect(urls).not.toContain("https://github.com/good/repo/issues/2");
    expect(urls).not.toContain("https://github.com/good/repo/issues/3");
    expect(urls.some((u) => /dead|closed|archive/.test(u))).toBe(false);
    expect(r.hidden).toEqual({ assigned: 1, inactive: 1, pr_restricted: 1, archived: 1, linked_pr: 1 });
  });

  it("every card carries a score breakdown, difficulty reasons, badges and a checked-at time", async () => {
    await signIn(env);
    const card = (await find()).issues.find((i) => i.number === 1)!;
    expect(card.score).toBeGreaterThan(70);
    expect(card.scoreParts).toHaveLength(6);
    expect(card.scoreParts.reduce((s, p) => s + p.value * p.weight, 0)).toBeCloseTo(card.score!, -1);
    expect(card.difficulty.level).toBe("easy");
    expect(card.difficulty.reasons.length).toBeGreaterThan(0);
    expect(card.license).toBe("MIT");
    expect(card.aiPolicy).toContain("AI-assisted PRs must be disclosed");
    expect(card.assignmentRequired).toBe(true);
    expect(card.checkedAt).toBe(env.clock.current.toISOString());
  });

  it("marks crowded issues (2+ claimants) and hides them on request", async () => {
    await signIn(env);
    const crowded = (await find()).issues.find((i) => i.number === 4)!;
    expect(crowded.competition).toEqual({ claimants: 2, crowded: true });
    expect(crowded.scoreParts.find((p) => p.key === "noRecentClaim")?.value).toBe(0);
    expect((await find("tab=all&hideCrowded=true")).issues.map((i) => i.number)).toEqual([1]);
  });

  it("applies filters: difficulty, minScore, stars range, topic", async () => {
    await signIn(env);
    expect((await find("tab=all&difficulty=hard")).issues).toEqual([]);
    expect((await find("tab=all&minScore=100")).issues).toEqual([]);
    expect((await find("tab=all&maxStars=10")).issues).toEqual([]);
    expect((await find("tab=all&minStars=10")).issues.length).toBe(2);
    expect((await find("tab=all&topic=cli")).issues.length).toBe(2);
    expect((await find("tab=all&topic=ml")).issues).toEqual([]);
  });

  it("rejects invalid filter values", async () => {
    await signIn(env);
    const res = await getIssues(req("/api/issues?minScore=500"));
    expect(res.status).toBe(400);
    expect((await res.json()).error.issues[0].path).toBe("minScore");
  });

  it("For You tab keeps repos matching starred topics, falling back to all with a flag", async () => {
    await signIn(env, "alice", { topics: ["cli"] });
    expect((await find("tab=for-you")).topicFallback).toBe(false);
    await env.c.repos.users.updateProfile(env.auth.userId!, { topics: ["ml"] });
    const r = await find("tab=for-you");
    expect(r.topicFallback).toBe(true);
    expect(r.issues.length).toBe(2);
  });

  it("returns nothing (no GitHub calls) for a user without languages", async () => {
    await signIn(env, "alice", { languages: [] });
    await env.c.repos.users.updateProfile(env.auth.userId!, { languages: [] });
    expect((await find()).issues).toEqual([]);
    expect(env.gh.calls).toEqual([]);
  });

  it("serves the second load from cache (search, repo stats, timelines) and records impressions", async () => {
    await signIn(env);
    await find();
    const callsAfterFirst = env.gh.calls.length;
    await find();
    expect(env.gh.calls.length).toBe(callsAfterFirst);
    const [row] = await db.query<{ n: number }>(
      "select count(*)::int as n from issue_impressions where kind = 'shown'",
    );
    expect(row?.n).toBe(4);
  });

  it("keeps the list when one timeline read fails: that card stays unchecked", async () => {
    await signIn(env);
    env.gh.routes.unshift({ match: "/repos/good/repo/issues/1/timeline", status: 500 });
    const r = await find();
    const byNumber = (n: number) => r.issues.find((i) => i.url.endsWith(`/good/repo/issues/${n}`));
    expect(byNumber(1)?.checkedAt).toBeNull();
    expect(byNumber(4)?.checkedAt).not.toBeNull();
    expect(r.complete).toBe(false);
  });

  it("uses the signed-in user's own token", async () => {
    await signIn(env, "bob");
    await find();
    expect(env.tokens).toContain("token-bob");
  });

  it("demotes an issue that 3+ users saved this week (anti-swarm)", async () => {
    const me = await signIn(env, "me");
    for (const login of ["u1", "u2", "u3"]) {
      const id = await signIn(env, login);
      await env.c.repos.impressions.record(
        id,
        ["https://github.com/good/repo/issues/1"],
        "saved",
        env.clock.current,
      );
    }
    env.auth.userId = me;
    const r = await find();
    const first = r.issues.find((i) => i.number === 1)!;
    expect(first.demoted).toBe(true);
    expect(r.issues[0]?.number).toBe(4);
  });

  it("limits fresh repo-stat computations and reports pending repos", async () => {
    const items = Array.from({ length: 22 }, (_, i) => ghIssue(`own${i}/r`, 1));
    env = buildTestContainer(db, [
      { match: /^\/search\/issues/, body: { total_count: 22, incomplete_results: false, items } },
      ...items.flatMap((_, i) => repoRoutes(`own${i}/r`)),
      ...items.map((_, i) => timelineRoute(`own${i}/r`, 1, [])),
    ]);
    await signIn(env);
    const r = await find();
    expect(r.issues).toHaveLength(22);
    expect(r.pendingRepos).toHaveLength(22 - FINDER_SYNC_REPOS);
    expect(r.issues.filter((i) => i.pending).every((i) => i.score === null)).toBe(true);
  });
});

describe("GET /api/issues phase=fast (first cards before claim checks)", () => {
  const searches = () => env.gh.calls.filter((c) => c.includes("/search/issues")).length;
  const timelines = () => env.gh.calls.filter((c) => c.includes("/timeline")).length;
  const later = (ms: number) => (env.clock.current = new Date(env.clock.current.getTime() + ms));
  const shown = async () =>
    (
      await db.query<{ n: number }>("select count(*)::int as n from issue_impressions where kind = 'shown'")
    )[0]?.n;

  it("skips timeline fetches, marks cards unchecked and incomplete; full then checks and hides", async () => {
    await signIn(env);
    const fast = await find("tab=all&phase=fast");
    expect(timelines()).toBe(0);
    expect(fast.complete).toBe(false);
    expect(fast.issues.every((i) => i.checkedAt === null)).toBe(true);
    // No repo stats computed yet: every card is "score pending" and the browser fills the repos.
    expect(env.gh.calls.some((c) => c.startsWith("GET /repos/") && !c.includes("/timeline"))).toBe(false);
    expect(fast.issues.every((i) => i.pending && i.score === null)).toBe(true);
    expect(fast.pendingRepos.sort()).toEqual(["closed/door", "dead/repo", "good/repo", "old/archive"]);
    // Unchecked: the linked-PR issue still shows, with no claimants yet.
    const good = (r: FinderResult) =>
      r.issues
        .filter((i) => i.repo === "good/repo")
        .map((i) => i.number)
        .sort();
    expect(good(fast)).toEqual([1, 3, 4]);
    expect(fast.issues.find((i) => i.number === 4)!.competition).toEqual({ claimants: 0, crowded: false });
    expect(await shown()).toBe(0); // the full answer follows; only that list counts as shown

    const full = await find("tab=all&phase=full");
    expect(full.complete).toBe(true);
    expect(await shown()).toBe(full.issues.length);
    expect(good(full)).toEqual([1, 4]);
    expect(full.issues.some((i) => i.repo !== "good/repo")).toBe(false);
    expect(full.issues.every((i) => i.checkedAt !== null)).toBe(true);
    // A later fast load uses the cached checks and is already complete.
    expect((await find("tab=all&phase=fast")).complete).toBe(true);
  });

  it("serves a stale search (cron-warmed) fast, and refreshes it on full", async () => {
    await signIn(env);
    await find("tab=all&phase=full");
    expect(searches()).toBe(1);
    later(SEARCH_TTL_MS + 60_000);
    const fast = await find("tab=all&phase=fast");
    expect(searches()).toBe(1);
    expect(fast.complete).toBe(false);
    expect(fast.issues.length).toBeGreaterThan(0);
    await find("tab=all&phase=full");
    expect(searches()).toBe(2);
    later(STALE_SEARCH_MS + 60_000);
    await find("tab=all&phase=fast");
    expect(searches()).toBe(3);
  });

  it("rejects an unknown phase", async () => {
    await signIn(env);
    expect((await getIssues(req("/api/issues?phase=slow"))).status).toBe(400);
  });
});

describe("GET /api/repo-stats/{owner}/{repo}", () => {
  it("computes on demand and returns repo-level score parts", async () => {
    await signIn(env);
    const res = await getRepoStats(req("/api/repo-stats/good/repo"), params({ owner: "good", repo: "repo" }));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.stats.newcomerMergeRate).toBe(0.8);
    // Sampled PRs got their first maintainer reply 1–8 days after opening → median 4.5 days.
    expect(body.stats.medianFirstResponseHours).toBe(108);
    expect(body.hiddenReason).toBeNull();
    expect(body.parts).toHaveLength(6);
  });
  it("reports why a repo is hidden; 404 for unknown; 400 for invalid names", async () => {
    await signIn(env);
    expect(
      (await (await getRepoStats(req("/x"), params({ owner: "dead", repo: "repo" }))).json()).hiddenReason,
    ).toBe("inactive");
    expect((await getRepoStats(req("/x"), params({ owner: "no", repo: "such" }))).status).toBe(404);
    expect((await getRepoStats(req("/x"), params({ owner: "a", repo: ".." }))).status).toBe(400);
  });
});

describe("GET /api/issue-status (live re-check)", () => {
  it("reports an available issue", async () => {
    await signIn(env);
    const res = await getStatus(req("/x"), params({ owner: "good", repo: "repo", n: "1" }));
    expect(await res.json()).toMatchObject({ available: true, reason: null, assignees: [] });
  });

  it("an issue assigned after caching shows as taken ('Just got taken')", async () => {
    await signIn(env);
    await find();
    const issue = ghIssue("good/repo", 1, {
      assignee: { login: "fast", id: 3 },
      assignees: [{ login: "fast", id: 3 }],
    });
    env.gh.routes.unshift(issueRoute(issue));
    const res = await getStatus(req("/x"), params({ owner: "good", repo: "repo", n: "1" }));
    expect(await res.json()).toMatchObject({ available: false, reason: "assigned", assignees: ["fast"] });
  });

  it("reports linked PRs and closed issues", async () => {
    await signIn(env);
    expect(
      await (await getStatus(req("/x"), params({ owner: "good", repo: "repo", n: "3" }))).json(),
    ).toMatchObject({ reason: "linked_pr", linkedPr: "https://github.com/good/repo/pull/99" });
    env.gh.routes.unshift(issueRoute(ghIssue("good/repo", 1, { state: "closed" })));
    expect(
      (await (await getStatus(req("/x"), params({ owner: "good", repo: "repo", n: "1" }))).json()).reason,
    ).toBe("closed");
  });

  it("404 for missing issues and pull requests, 400 for bad numbers", async () => {
    await signIn(env);
    expect((await getStatus(req("/x"), params({ owner: "good", repo: "repo", n: "77" }))).status).toBe(404);
    env.gh.routes.unshift(issueRoute(ghIssue("good/repo", 5, { pull_request: { url: "x" } })));
    expect((await getStatus(req("/x"), params({ owner: "good", repo: "repo", n: "5" }))).status).toBe(404);
    expect((await getStatus(req("/x"), params({ owner: "good", repo: "repo", n: "0" }))).status).toBe(400);
  });
});
