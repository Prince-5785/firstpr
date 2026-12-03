import type { GitHubClient } from "../lib/github/client";
import type {
  GhComment,
  GhCommit,
  GhCommunityProfile,
  GhIssue,
  GhRepo,
  GhReview,
  GhSearchResult,
  GhTimelineEvent,
} from "../lib/github/types";
import { CLAIM_WINDOW_DAYS, isClaimComment, isMaintainer } from "../domain/claims";
import { median } from "../domain/score";

/** Raised when any input used to score an issue is dated at or after its cut-off `t`. */
export class FutureDataError extends Error {
  constructor(
    readonly field: string,
    readonly value: string,
    readonly t: string,
  ) {
    super(`Future data: ${field}=${value} is not before t=${t}`);
  }
}

/** The no-peeking guard (PROOF_PLAN §1): every input timestamp must be strictly before t. */
export function assertNoFutureData(inputs: { field: string; at: string | null }[], t: Date): void {
  for (const i of inputs) {
    if (i.at !== null && new Date(i.at).getTime() >= t.getTime())
      throw new FutureDataError(i.field, i.at, t.toISOString());
  }
}

export interface RepoAsOf {
  repo: string;
  t: string;
  newcomerMergeRate: number | null;
  newcomerSample: number;
  medianFirstResponseHours: number | null;
  lastCommitAt: string | null;
  /** Today's values: GitHub has no history API for these (documented limitation). */
  hasContributing: boolean;
  hasLicense: boolean;
  hasCoc: boolean;
  starsToday: number;
  inputs: { field: string; at: string | null }[];
}

export interface IssueAsOf {
  recentClaim: boolean;
  /** Logins behind the recent claim comments (for the "first-time claimer" experiment). */
  claimers: string[];
  lastActivityAt: string;
  inputs: { field: string; at: string | null }[];
}

const day = (d: Date) => d.toISOString().slice(0, 10);
const RESPONSE_SAMPLE = 3;

/**
 * Repo signals using only data from before `t`:
 * - newcomer PRs closed in [t-180d, t) via search (closed:FROM..DAY-BEFORE-t),
 * - first maintainer response from comments/reviews dated before t,
 * - last commit before t via commits?until=.
 */
export async function repoAsOf(
  gh: GitHubClient,
  repo: string,
  t: Date,
  beforeSearch: () => Promise<void> = async () => {},
): Promise<RepoAsOf | null> {
  const meta = await gh.getOrNull<GhRepo>(`/repos/${repo}`);
  if (!meta) return null;
  const from = new Date(t.getTime() - 180 * 86_400_000);
  const to = new Date(t.getTime() - 86_400_000);
  await beforeSearch();
  const q = encodeURIComponent(`repo:${repo} is:pr is:closed closed:${day(from)}..${day(to)}`);
  const res = await gh.getOrNull<GhSearchResult<GhIssue>>(
    `/search/issues?q=${q}&sort=created&order=desc&per_page=100`,
  );
  const prs = (res?.items ?? []).filter(
    (p) =>
      p.closed_at &&
      new Date(p.closed_at) < t &&
      !isMaintainer(p.author_association) &&
      !p.user?.login.endsWith("[bot]"),
  );
  const inputs: { field: string; at: string | null }[] = prs.map((p) => ({
    field: `pr#${p.number}.closed_at`,
    at: p.closed_at ?? null,
  }));

  const responses: number[] = [];
  for (const pr of prs.slice(0, RESPONSE_SAMPLE)) {
    const [comments, reviews] = await Promise.all([
      gh.getOrNull<GhComment[]>(`/repos/${repo}/issues/${pr.number}/comments?per_page=50`),
      gh.getOrNull<GhReview[]>(`/repos/${repo}/pulls/${pr.number}/reviews?per_page=50`),
    ]);
    const times = [
      ...(comments ?? [])
        .filter((c) => isMaintainer(c.author_association) && c.user?.login !== pr.user?.login)
        .map((c) => c.created_at),
      ...(reviews ?? [])
        .filter(
          (r) => isMaintainer(r.author_association) && r.user?.login !== pr.user?.login && r.submitted_at,
        )
        .map((r) => r.submitted_at as string),
    ]
      .filter((x) => new Date(x) < t)
      .sort();
    const first = times[0] ?? pr.closed_at;
    if (!first) continue;
    inputs.push({ field: `pr#${pr.number}.first_response`, at: first });
    responses.push(Math.max(0, (new Date(first).getTime() - new Date(pr.created_at).getTime()) / 3_600_000));
  }

  const commits = await gh.getOrNull<GhCommit[]>(
    `/repos/${repo}/commits?until=${encodeURIComponent(t.toISOString())}&per_page=1`,
  );
  const lastCommitAt = commits?.[0]?.commit.committer?.date ?? commits?.[0]?.commit.author?.date ?? null;
  inputs.push({ field: "last_commit", at: lastCommitAt });

  const community = await gh.getOrNull<GhCommunityProfile>(`/repos/${repo}/community/profile`);
  const result: RepoAsOf = {
    repo,
    t: t.toISOString(),
    newcomerMergeRate: prs.length ? prs.filter((p) => p.pull_request?.merged_at).length / prs.length : null,
    newcomerSample: prs.length,
    medianFirstResponseHours: median(responses),
    lastCommitAt,
    hasContributing: Boolean(community?.files?.contributing),
    hasLicense: Boolean(meta.license) || Boolean(community?.files?.license),
    hasCoc: Boolean(community?.files?.code_of_conduct || community?.files?.code_of_conduct_file),
    starsToday: meta.stargazers_count,
    inputs,
  };
  assertNoFutureData(inputs, t);
  return result;
}

/** Issue signals before t, plus the outcome label (which is allowed to look at the future). */
export function issueAsOf(issue: GhIssue, timeline: GhTimelineEvent[], t: Date): IssueAsOf {
  const before = timeline.filter(
    (e) => e.event === "commented" && e.created_at && new Date(e.created_at) < t,
  );
  const cutoff = t.getTime() - CLAIM_WINDOW_DAYS * 86_400_000;
  const claims = before.filter(
    (e) =>
      !isMaintainer(e.author_association) &&
      isClaimComment(e.body) &&
      new Date(e.created_at as string).getTime() >= cutoff,
  );
  const recentClaim = claims.length > 0;
  const claimers = [
    ...new Set(claims.map((e) => (e.actor ?? e.user)?.login).filter((l): l is string => !!l)),
  ];
  const lastActivityAt = [issue.created_at, ...before.map((e) => e.created_at as string)]
    .sort()
    .at(-1) as string;
  const inputs = [
    { field: "issue.created_at", at: issue.created_at },
    ...before.map((e) => ({ field: "comment", at: e.created_at ?? null })),
  ];
  assertNoFutureData(inputs, t);
  return { recentClaim, claimers, lastActivityAt, inputs };
}

/**
 * True when none of the claimers had opened a PR in the repo before `t` (a first-time claimer).
 * One search per claimer; `created:<day(t)` keeps it strictly before t.
 */
export async function claimByFirstTimer(
  gh: GitHubClient,
  repo: string,
  claimers: string[],
  t: Date,
  beforeSearch: () => Promise<void> = async () => {},
): Promise<boolean> {
  if (claimers.length === 0) return false;
  for (const login of claimers) {
    await beforeSearch();
    const q = encodeURIComponent(`repo:${repo} is:pr author:${login} created:<${day(t)}`);
    const res = await gh.getOrNull<GhSearchResult<GhIssue>>(`/search/issues?q=${q}&per_page=1`);
    if ((res?.total_count ?? 0) > 0) return false;
  }
  return true;
}

/** Outcome: 1 if a PR in the same repo that references the issue was merged and its author is not a maintainer. */
export function outcome(timeline: GhTimelineEvent[], repo: string): 0 | 1 {
  for (const e of timeline) {
    const src = e.source?.issue;
    if (e.event !== "cross-referenced" || !src?.pull_request?.merged_at) continue;
    if (src.repository_url && !src.repository_url.toLowerCase().endsWith(`/repos/${repo.toLowerCase()}`))
      continue;
    if (isMaintainer(src.author_association)) continue;
    if (src.user?.login?.endsWith("[bot]")) continue;
    return 1;
  }
  return 0;
}

/** At most `perRepo` issues per repo, spread across repos, deterministic order. */
export function sampleIssues<T extends { repo: string; key: string }>(
  items: T[],
  perRepo: number,
  target: number,
): T[] {
  const byRepo = new Map<string, T[]>();
  for (const it of [...items].sort((a, b) => a.key.localeCompare(b.key))) {
    const list = byRepo.get(it.repo) ?? [];
    if (list.length < perRepo) list.push(it);
    byRepo.set(it.repo, list);
  }
  const out: T[] = [];
  for (let round = 0; round < perRepo && out.length < target; round++) {
    for (const list of byRepo.values()) {
      const it = list[round];
      if (it && out.length < target) out.push(it);
    }
  }
  return out;
}
