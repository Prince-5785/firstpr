/**
 * Score backtest (PROOF_PLAN §1, SPEC F3).
 *   GITHUB_TOKEN=$(gh auth token) npm run backtest -- [--target 1000] [--per-repo 3] [--from 2026-03-01] [--to 2026-08-31]
 * Raw API responses are cached in data/raw, so re-runs cost no API calls.
 * Writes data/backtest.csv, data/backtest-results.json and docs/BACKTEST.md.
 */
import { mkdir, writeFile } from "node:fs/promises";
import { parseArgs } from "node:util";
import { analyse, toMarkdown, type BacktestRow } from "../src/backtest/analyze";
import {
  claimByFirstTimer,
  issueAsOf,
  outcome,
  repoAsOf,
  sampleIssues,
  type RepoAsOf,
} from "../src/backtest/asOf";
import { GitHubClient } from "../src/lib/github/client";
import { createDiskFetch } from "../src/lib/github/diskFetch";
import type { GhIssue, GhSearchResult, GhTimelineEvent } from "../src/lib/github/types";
import { daysBetween } from "../src/domain/score";
import { repoFromApiUrl, issueUrl } from "../src/domain/urls";
import { unitHash } from "../src/domain/metrics";

const { values } = parseArgs({
  options: {
    target: { type: "string", default: "1000" },
    "per-repo": { type: "string", default: "3" },
    from: { type: "string", default: "2026-03-01" },
    to: { type: "string", default: "2026-08-31" },
    pages: { type: "string", default: "1" },
  },
});
const TARGET = Number(values.target);
const LANGUAGES = ["TypeScript", "JavaScript", "Python", "Go", "Rust", "Java", "C++", "Ruby"];
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

let lastNetworkSearch = 0;
let networkCalls = 0;
const gh = new GitHubClient({
  token: process.env.GITHUB_TOKEN,
  fetch: createDiskFetch(
    "data/raw",
    "cache",
    fetch,
    (url) => {
      networkCalls++;
      if (url.includes("/search/")) lastNetworkSearch = Date.now();
    },
    { retries: 6, backoffMs: 60_000 },
  ),
});
// Search allows 30 requests/min: keep network searches 2.1 s apart (cached ones are free).
const searchGate = async () => {
  const wait = lastNetworkSearch + 2500 - Date.now();
  if (wait > 0) await sleep(wait);
};

console.log(`Collecting closed beginner issues ${values.from}..${values.to}`);
// Sample by monthly creation buckets: sorting the whole window by newest would pick issues created at
// its very end, which by construction closed within days.
const buckets: [string, string][] = [];
for (
  let d = new Date(`${values.from}T00:00:00Z`);
  d.getTime() < new Date(`${values.to}T00:00:00Z`).getTime() - 60 * 86_400_000;
  d = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1))
) {
  const end = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0));
  buckets.push([d.toISOString().slice(0, 10), end.toISOString().slice(0, 10)]);
}
const candidates: { key: string; repo: string; issue: GhIssue; t: Date }[] = [];
let seen = 0;
let closedWithin3Days = 0;
for (const lang of LANGUAGES) {
  for (const [bFrom, bTo] of buckets) {
    for (let page = 1; page <= Number(values.pages); page++) {
      await searchGate();
      const q = encodeURIComponent(
        `is:issue is:closed label:"good first issue" language:"${lang}" created:${bFrom}..${bTo} closed:${values.from}..${values.to}`,
      );
      const res = await gh.getOrNull<GhSearchResult<GhIssue>>(
        `/search/issues?q=${q}&sort=created&order=desc&per_page=100&page=${page}`,
      );
      for (const issue of res?.items ?? []) {
        if (issue.pull_request) continue;
        seen++;
        const t = new Date(new Date(issue.created_at).getTime() + 3 * 86_400_000);
        // A user at time t would never have seen an issue that was already closed.
        if (issue.closed_at && new Date(issue.closed_at) < t) {
          closedWithin3Days++;
          continue;
        }
        const repo = repoFromApiUrl(issue.repository_url);
        candidates.push({ key: String(unitHash(issue.html_url)), repo, issue, t });
      }
      if ((res?.items.length ?? 0) < 100) break;
    }
  }
  console.log(`  ${lang}: ${candidates.length} candidates so far`);
}
console.log(`  ${closedWithin3Days} of ${seen} issues were closed within 3 days of opening and are excluded`);

const unique = [...new Map(candidates.map((c) => [c.issue.html_url, c])).values()];
const sample = sampleIssues(unique, Number(values["per-repo"]), TARGET);
const repos = [...new Set(sample.map((s) => s.repo))];
console.log(`Sampled ${sample.length} issues from ${repos.length} repos`);

const repoData = new Map<string, RepoAsOf>();
let done = 0;
for (const repo of repos) {
  const tRepo = new Date(Math.min(...sample.filter((s) => s.repo === repo).map((s) => s.t.getTime())));
  try {
    const r = await repoAsOf(gh, repo, tRepo, searchGate);
    if (r) repoData.set(repo, r);
  } catch (err) {
    console.error(`  skip ${repo}: ${(err as Error).message}`);
  }
  if (++done % 20 === 0) console.log(`  repos ${done}/${repos.length} (network calls: ${networkCalls})`);
}

const rows: BacktestRow[] = [];
for (const s of sample) {
  const r = repoData.get(s.repo);
  if (!r) continue;
  const timeline =
    (await gh.getOrNull<GhTimelineEvent[]>(
      `/repos/${s.repo}/issues/${s.issue.number}/timeline?per_page=100`,
    )) ?? [];
  try {
    const i = issueAsOf(s.issue, timeline, s.t);
    rows.push({
      issueUrl: issueUrl(s.repo, s.issue.number),
      repo: s.repo,
      t: s.t.toISOString(),
      stars: r.starsToday,
      label: outcome(timeline, s.repo),
      claimByFirstTimer: await claimByFirstTimer(gh, s.repo, i.claimers, s.t, searchGate),
      inputs: {
        newcomerMergeRate: r.newcomerMergeRate,
        newcomerSample: r.newcomerSample,
        medianFirstResponseHours: r.medianFirstResponseHours,
        daysSinceRepoActivity: r.lastCommitAt ? daysBetween(r.lastCommitAt, s.t) : null,
        daysSinceIssueActivity: daysBetween(i.lastActivityAt, s.t),
        hasContributing: r.hasContributing,
        hasLicense: r.hasLicense,
        hasCodeOfConduct: r.hasCoc,
        recentClaim: i.recentClaim,
      },
    });
  } catch (err) {
    console.error(`  skip ${s.issue.html_url}: ${(err as Error).message}`);
  }
}
console.log(`Scored ${rows.length} issues (network calls this run: ${networkCalls})`);

const header =
  "issue_url,repo,t,stars,newcomer_merge_rate,newcomer_sample,median_first_response_hours,days_since_repo_activity,days_since_issue_activity,has_contributing,has_license,has_coc,recent_claim,recent_claim_by_first_timer,label";
const csv = [
  header,
  ...rows.map((r) =>
    [
      r.issueUrl,
      r.repo,
      r.t,
      r.stars,
      r.inputs.newcomerMergeRate ?? "",
      r.inputs.newcomerSample,
      r.inputs.medianFirstResponseHours?.toFixed(2) ?? "",
      r.inputs.daysSinceRepoActivity?.toFixed(2) ?? "",
      r.inputs.daysSinceIssueActivity?.toFixed(2) ?? "",
      r.inputs.hasContributing,
      r.inputs.hasLicense,
      r.inputs.hasCodeOfConduct,
      r.inputs.recentClaim,
      r.claimByFirstTimer ?? false,
      r.label,
    ].join(","),
  ),
].join("\n");

const results = analyse(
  rows,
  { from: values.from as string, to: values.to as string, perRepo: Number(values["per-repo"]) },
  new Date(),
);
await mkdir("docs", { recursive: true });
await writeFile("data/backtest.csv", csv + "\n");
await writeFile("data/backtest-results.json", JSON.stringify(results, null, 2) + "\n");
const notes = [
  `${closedWithin3Days} of ${seen} sampled-window issues (${Math.round((closedWithin3Days / Math.max(seen, 1)) * 100)}%) were closed within 3 days of being opened, before \`t\`, and are excluded: by the time a newcomer would find them, they were gone.`,
  "Which weights the app uses, and why: `docs/DECISIONS.md` #17 (update it after every re-run).",
];
await writeFile("docs/BACKTEST.md", toMarkdown(results, notes));
console.log(toMarkdown(results, notes));
