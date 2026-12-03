import { describe, expect, it } from "vitest";
import {
  analyse,
  aucFor,
  bandsTable,
  experiments,
  keep,
  normaliseStars,
  scoreRows,
  scoresWithStars,
  tertileCuts,
  signalAuc,
  toMarkdown,
  tuneWeights,
  type BacktestRow,
} from "@/backtest/analyze";
import {
  assertNoFutureData,
  claimByFirstTimer,
  FutureDataError,
  issueAsOf,
  outcome,
  repoAsOf,
  sampleIssues,
} from "@/backtest/asOf";
import { GitHubClient } from "@/lib/github/client";
import { SPEC_WEIGHTS } from "@/domain/score";
import { fakeGitHub } from "../helpers/fakeGithub";
import { commentEvent, crossRefEvent, ghIssue, ghRepo } from "../helpers/factories";

const T = new Date("2026-05-10T00:00:00Z");
const before = (d: number) => new Date(T.getTime() - d * 86_400_000).toISOString();
const after = (d: number) => new Date(T.getTime() + d * 86_400_000).toISOString();

describe("no peeking at the future (PROOF_PLAN §1)", () => {
  it("throws when any input timestamp is at or after t", () => {
    expect(() =>
      assertNoFutureData(
        [
          { field: "a", at: before(1) },
          { field: "b", at: null },
        ],
        T,
      ),
    ).not.toThrow();
    expect(() => assertNoFutureData([{ field: "last_commit", at: T.toISOString() }], T)).toThrow(
      FutureDataError,
    );
    expect(() => assertNoFutureData([{ field: "x", at: after(1) }], T)).toThrow("Future data: x=");
  });

  it("issueAsOf ignores comments after t and flags claims in the 14 days before t", () => {
    const issue = ghIssue("o/r", 1, { created_at: before(3) });
    const r = issueAsOf(
      issue,
      [commentEvent("a", "can I work on this?", before(1)), commentEvent("b", "Done!", after(2))],
      T,
    );
    expect(r.recentClaim).toBe(true);
    expect(r.lastActivityAt).toBe(before(1));
    expect(r.inputs.every((i) => new Date(i.at!) < T)).toBe(true);
  });

  it("issueAsOf: an issue created after t is rejected", () => {
    expect(() => issueAsOf(ghIssue("o/r", 1, { created_at: after(1) }), [], T)).toThrow(FutureDataError);
  });

  it("repoAsOf only uses PRs, responses and commits from before t", async () => {
    const pr = (n: number, closed: string, merged: boolean, assoc = "CONTRIBUTOR") => ({
      ...ghIssue("o/r", n, {
        created_at: before(40),
        closed_at: closed,
        author_association: assoc as never,
        user: { login: `u${n}`, id: n },
      }),
      pull_request: { merged_at: merged ? closed : null },
    });
    const gh = new GitHubClient({
      fetch: fakeGitHub([
        { match: "/repos/o/r", body: ghRepo("o/r", { stargazers_count: 50 }) },
        {
          match: /^\/search\/issues\?q=repo:o\/r is:pr is:closed closed:2025-11-11\.\.2026-05-09/,
          body: {
            total_count: 4,
            incomplete_results: false,
            items: [
              pr(1, before(10), true),
              pr(2, before(20), false),
              pr(3, before(5), true, "MEMBER"),
              pr(4, after(1), true),
            ],
          },
        },
        {
          match: "/repos/o/r/issues/1/comments",
          body: [{ id: 1, user: { login: "m" }, created_at: before(39), author_association: "OWNER" }],
        },
        { match: "/repos/o/r/pulls/1/reviews", body: [] },
        {
          match: "/repos/o/r/issues/2/comments",
          body: [{ id: 2, user: { login: "m" }, created_at: after(5), author_association: "OWNER" }],
        },
        { match: "/repos/o/r/pulls/2/reviews", body: [] },
        {
          match: "/repos/o/r/commits?until=2026-05-10",
          body: [{ sha: "x", commit: { message: "m", committer: { date: before(2) } } }],
        },
        {
          match: "/repos/o/r/community/profile",
          body: { files: { contributing: { url: "c" }, license: null, code_of_conduct: null } },
        },
      ]).fetch,
    });
    let gated = 0;
    const r = (await repoAsOf(gh, "o/r", T, async () => void gated++))!;
    expect(gated).toBe(1);
    expect(r.newcomerSample).toBe(2);
    expect(r.newcomerMergeRate).toBe(0.5);
    // PR 1: maintainer replied after 1 day. PR 2: the reply came after t, so its close time counts.
    expect(r.medianFirstResponseHours).toBe((24 + 20 * 24) / 2);
    expect(r.lastCommitAt).toBe(before(2));
    expect(r).toMatchObject({ hasContributing: true, hasLicense: true, hasCoc: false, starsToday: 50 });
  });

  it("repoAsOf returns null for a missing repo", async () => {
    expect(await repoAsOf(new GitHubClient({ fetch: fakeGitHub().fetch }), "no/repo", T)).toBeNull();
  });
});

describe("outcome label", () => {
  it("is 1 only for a merged, same-repo PR by a non-maintainer", () => {
    const merged = crossRefEvent("o/r", 5, "closed");
    merged.source!.issue!.pull_request!.merged_at = after(3);
    merged.source!.issue!.author_association = "CONTRIBUTOR";
    expect(outcome([merged], "o/r")).toBe(1);
    expect(outcome([merged], "other/repo")).toBe(0);
    const byMaintainer = structuredClone(merged);
    byMaintainer.source!.issue!.author_association = "MEMBER";
    expect(outcome([byMaintainer], "o/r")).toBe(0);
    const bot = structuredClone(merged);
    bot.source!.issue!.user = { login: "renovate[bot]", id: 1 };
    expect(outcome([bot], "o/r")).toBe(0);
    expect(outcome([crossRefEvent("o/r", 6, "open")], "o/r")).toBe(0);
    expect(outcome([], "o/r")).toBe(0);
  });
});

describe("sampleIssues", () => {
  it("caps per repo and spreads across repos", () => {
    const items = [
      ...Array.from({ length: 10 }, (_, i) => ({ repo: "big/one", key: `b${i}` })),
      { repo: "small/a", key: "a" },
      { repo: "small/b", key: "c" },
    ];
    const s = sampleIssues(items, 5, 4);
    expect(s.map((x) => x.repo)).toEqual(["small/a", "big/one", "small/b", "big/one"]);
    expect(sampleIssues(items, 5, 100).filter((x) => x.repo === "big/one")).toHaveLength(5);
  });
});

function row(i: number, good: boolean, label: 0 | 1): BacktestRow {
  return {
    issueUrl: `https://github.com/r${i}/x/issues/1`,
    repo: `r${i}/x`,
    t: T.toISOString(),
    stars: 1000 - i,
    label,
    inputs: {
      newcomerMergeRate: good ? 0.9 : 0.1,
      newcomerSample: 10,
      medianFirstResponseHours: 24,
      daysSinceRepoActivity: 3,
      daysSinceIssueActivity: good ? 2 : 100,
      hasContributing: true,
      hasLicense: true,
      hasCodeOfConduct: true,
      recentClaim: !good,
    },
  };
}

describe("analysis", () => {
  const rows = Array.from({ length: 200 }, (_, i) =>
    row(i, i % 2 === 0, (i % 2 === 0 ? (i % 10 === 0 ? 0 : 1) : i % 10 === 1 ? 1 : 0) as 0 | 1),
  );

  it("scores rows and computes AUC", () => {
    expect(scoreRows(rows.slice(0, 2), SPEC_WEIGHTS)[0]).toBeGreaterThan(
      scoreRows(rows.slice(0, 2), SPEC_WEIGHTS)[1]!,
    );
    expect(aucFor(rows, SPEC_WEIGHTS)).toBeGreaterThan(0.7);
  });

  it("tuning never lowers training AUC and keeps weights summing to ~100", () => {
    const tuned = tuneWeights(rows);
    expect(aucFor(rows, tuned)!).toBeGreaterThanOrEqual(aucFor(rows, SPEC_WEIGHTS)!);
    expect(Object.values(tuned).reduce((a, b) => a + b, 0)).toBeCloseTo(100, 0);
  });

  it("tuning falls back to defaults if every weight would be zero", () => {
    const flat = rows.map((r) => ({ ...r, label: 0 as const }));
    expect(tuneWeights(flat)).toEqual(SPEC_WEIGHTS);
  });

  it("single-signal AUCs", () => {
    const s = signalAuc(rows);
    expect(s.newcomerMergeRate).toBeGreaterThan(0.7);
    expect(s.communityFiles).toBe(0.5);
  });

  it("produces a full report and markdown with the band table", () => {
    const r = analyse(rows, { from: "2026-03-01", to: "2026-08-31" }, T);
    expect(r.totals.issues).toBe(200);
    expect(r.test.defaultWeights.issues + r.train.issues).toBe(200);
    expect(r.test.defaultWeights.bands).toHaveLength(3);
    const md = toMarkdown(r);
    expect(md).toContain("| Score band | Issues | Merged by newcomer |");
    expect(md).toContain("Stars alone");
    expect(bandsTable([{ label: "0–40", min: 0, max: 40, issues: 0, merged: 0, rate: null }])).toContain(
      "| 0–40 | 0 | – |",
    );
  });

  it("handles an empty dataset", () => {
    const r = analyse([], { from: "a", to: "b" }, T);
    expect(r.totals.mergeRate).toBe(0);
    expect(r.test.defaultWeights.auc).toBeNull();
  });
});

describe("score experiments", () => {
  const base = (i: number, label: 0 | 1, extra: Partial<BacktestRow> = {}): BacktestRow => ({
    issueUrl: `https://github.com/r${i}/x/issues/1`,
    repo: `r${i}/x`,
    t: T.toISOString(),
    stars: label ? 50_000 : 10,
    label,
    inputs: {
      newcomerMergeRate: 0.5,
      newcomerSample: 10,
      medianFirstResponseHours: 24,
      daysSinceRepoActivity: 3,
      daysSinceIssueActivity: 5,
      hasContributing: true,
      hasLicense: true,
      hasCodeOfConduct: false,
      recentClaim: i % 3 === 0,
    },
    ...extra,
  });

  it("normalises stars on a log scale and blends them into the score", () => {
    expect(normaliseStars(0)).toBe(0);
    expect(normaliseStars(99_999)).toBeCloseTo(1, 4);
    expect(normaliseStars(10_000_000)).toBe(1);
    const rows = [base(1, 1), base(2, 0)];
    expect(scoresWithStars(rows, 0)).toEqual(scoreRows(rows, SPEC_WEIGHTS));
    const [hi, lo] = scoresWithStars(rows, 30);
    expect(hi!).toBeGreaterThan(lo!);
  });

  it("cuts bands at tertiles and only keeps changes worth 0.005 AUC", () => {
    expect(tertileCuts([10, 20, 30, 40, 50, 60])).toEqual([30, 50]);
    expect(keep(0.7, 0.71)).toBe("yes");
    expect(keep(0.7, 0.703)).toBe("no");
    expect(keep(null, 0.7)).toBe("no (not enough data)");
  });

  it("measures each change against the base score on the test split", () => {
    const rows = Array.from({ length: 60 }, (_, i) =>
      base(i, (i % 2) as 0 | 1, { claimByFirstTimer: i % 3 === 0 && i % 2 === 0 }),
    );
    const e = experiments(rows.slice(0, 40), rows.slice(40));
    // Stars perfectly separate the labels here, so tuning picks a positive weight and test AUC rises.
    expect(e.logStars.weight).toBeGreaterThan(0);
    expect(e.logStars.aucAfter!).toBeGreaterThan(e.logStars.aucBefore!);
    expect(e.claimByFirstTimer.claims).toBe(rows.slice(40).filter((r) => r.inputs.recentClaim).length);
    expect(e.claimByFirstTimer.firstTimerClaims).toBeLessThanOrEqual(e.claimByFirstTimer.claims);
    expect(e.percentileBands.after.reduce((s, b) => s + b.issues, 0)).toBe(20);
    expect(e.percentileBands.before.map((b) => b.label)).toEqual(["0–40", "40–70", "70–100"]);
  });

  it("renders the experiments table", () => {
    const rows = Array.from({ length: 60 }, (_, i) => base(i, (i % 2) as 0 | 1));
    const md = toMarkdown(analyse(rows, { from: "a", to: "b", perRepo: 3 }, T));
    expect(md).toContain("## Experiments");
    expect(md).toContain("at most 3 per repo");
    expect(md).toContain("Edges at the training split's tertiles");
    expect(md).toContain("app weights: tuned, rounded");
  });
});

describe("claimByFirstTimer", () => {
  it("is true only when no claimer had a PR in the repo before t", async () => {
    const fake = fakeGitHub([
      { match: /author:old/, body: { total_count: 2, items: [] } },
      { match: /author:new/, body: { total_count: 0, items: [] } },
    ]);
    const gh = new GitHubClient({ token: "t", fetch: fake.fetch });
    let gates = 0;
    const gate = async () => void gates++;
    expect(await claimByFirstTimer(gh, "o/r", [], T, gate)).toBe(false);
    expect(await claimByFirstTimer(gh, "o/r", ["new"], T, gate)).toBe(true);
    expect(await claimByFirstTimer(gh, "o/r", ["new", "old"], T, gate)).toBe(false);
    expect(gates).toBe(3);
    expect(fake.calls.at(-1)).toContain("created:<2026-05-10");
  });

  it("issueAsOf reports who claimed it", () => {
    const issue = ghIssue("o/r", 1, { created_at: before(10) });
    const tl = [commentEvent("alice", "I'd like to work on this", before(2))];
    expect(issueAsOf(issue, tl, T).claimers).toEqual(["alice"]);
  });
});
