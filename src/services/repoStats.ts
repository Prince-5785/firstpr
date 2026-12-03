import { mapLimit, type Clock } from "../lib/async";
import type { GitHubClient } from "../lib/github/client";
import type { GhCommunityProfile, GhComment, GhPull, GhRepo, GhReview } from "../lib/github/types";
import type { Logger } from "../lib/logger";
import { isMaintainer } from "../domain/claims";
import { detectPrRestriction, extractAiPolicy, requiresAssignment } from "../domain/repoRules";
import { computeScore, daysBetween, median, type ScoreResult } from "../domain/score";
import type { RepoStats, RepoStatsRepo } from "../repositories/repoStats";

const STATS_TTL_MS = 24 * 3600_000;
const NEWCOMER_WINDOW_DAYS = 180;
export const RESPONSE_SAMPLE = 8;

function isBot(login: string | undefined): boolean {
  return !login || login.endsWith("[bot]");
}

/**
 * Newcomer PRs = PRs by people outside the maintainer team. GitHub reports `author_association` as of
 * *now*, so a first-timer whose PR was merged already shows as CONTRIBUTOR; counting only
 * FIRST_TIME_CONTRIBUTOR would systematically hide merges (see docs/DECISIONS.md).
 */
function newcomerPrs(pulls: GhPull[], now: Date, windowDays = NEWCOMER_WINDOW_DAYS): GhPull[] {
  const cutoff = now.getTime() - windowDays * 86_400_000;
  return pulls.filter(
    (p) =>
      p.closed_at !== null &&
      new Date(p.closed_at).getTime() >= cutoff &&
      new Date(p.closed_at).getTime() <= now.getTime() &&
      !isMaintainer(p.author_association) &&
      !isBot(p.user?.login),
  );
}

export function mergeRate(prs: GhPull[]): number | null {
  if (prs.length === 0) return null;
  return prs.filter((p) => p.merged_at).length / prs.length;
}

/** Hours until the first maintainer comment/review, or until a maintainer closed it. */
function firstResponseHours(pr: GhPull, comments: GhComment[], reviews: GhReview[]): number | null {
  const author = pr.user?.login;
  const times = [
    ...comments
      .filter((c) => isMaintainer(c.author_association) && c.user?.login !== author && !isBot(c.user?.login))
      .map((c) => c.created_at),
    ...reviews
      .filter((r) => isMaintainer(r.author_association) && r.user?.login !== author && r.submitted_at)
      .map((r) => r.submitted_at as string),
  ].sort();
  const first = times[0] ?? pr.closed_at;
  if (!first) return null;
  return Math.max(0, (new Date(first).getTime() - new Date(pr.created_at).getTime()) / 3_600_000);
}

export class RepoStatsService {
  constructor(
    private readonly repo: RepoStatsRepo,
    private readonly httpFetch: typeof fetch,
    private readonly clock: Clock,
    private readonly logger: Logger,
  ) {}

  /** Cached stats; computes at most `maxCompute` missing/stale repos, the rest stay pending (SPEC §8). */
  async getOrCompute(gh: GitHubClient, repos: string[], maxCompute = 20): Promise<Map<string, RepoStats>> {
    const unique = [...new Map(repos.map((r) => [r.toLowerCase(), r])).values()];
    const cached = await this.repo.getMany(unique);
    const now = this.clock.now().getTime();
    const stale = unique.filter((r) => {
      const s = cached.get(r.toLowerCase());
      return !s || now - s.computedAt.getTime() > STATS_TTL_MS;
    });
    const toCompute = stale.slice(0, maxCompute);
    const computed = await mapLimit(toCompute, 6, async (r) => {
      try {
        return await this.compute(gh, r);
      } catch (err) {
        this.logger.warn("repo stats failed", { repo: r, err });
        return null;
      }
    });
    for (const s of computed) if (s) cached.set(s.repo.toLowerCase(), s);
    return cached;
  }

  async compute(gh: GitHubClient, fullName: string): Promise<RepoStats | null> {
    const now = this.clock.now();
    const meta = await gh.getOrNull<GhRepo>(`/repos/${fullName}`);
    if (!meta) return null;
    const repo = meta.full_name;

    const [pulls, community, readme, hasDeepwiki] = await Promise.all([
      gh.getOrNull<GhPull[]>(`/repos/${repo}/pulls?state=closed&sort=updated&direction=desc&per_page=100`),
      gh.getOrNull<GhCommunityProfile>(`/repos/${repo}/community/profile`),
      gh.getOrNull<string>(`/repos/${repo}/readme`, { accept: "application/vnd.github.raw+json" }),
      this.deepwikiExists(repo),
    ]);

    const newcomer = newcomerPrs(pulls ?? [], now);
    const sample = [...newcomer]
      .sort((a, b) => b.created_at.localeCompare(a.created_at))
      .slice(0, RESPONSE_SAMPLE);
    const responses = await mapLimit(sample, 4, async (pr) => {
      const [comments, reviews] = await Promise.all([
        gh.getOrNull<GhComment[]>(`/repos/${repo}/issues/${pr.number}/comments?per_page=30`),
        gh.getOrNull<GhReview[]>(`/repos/${repo}/pulls/${pr.number}/reviews?per_page=30`),
      ]);
      return firstResponseHours(pr, comments ?? [], reviews ?? []);
    });
    const responseHours = responses.filter((h): h is number => h !== null);

    const contributingUrl = community?.files?.contributing?.url;
    const contributing = contributingUrl
      ? ((await gh.getOrNull<string>(contributingUrl, { accept: "application/vnd.github.raw+json" })) ?? "")
      : "";
    const rulesText = `${contributing}\n${readme ?? ""}`;
    const restriction = detectPrRestriction(rulesText);

    const stats: RepoStats = {
      repo,
      stars: meta.stargazers_count,
      archived: meta.archived || Boolean(meta.disabled),
      defaultBranch: meta.default_branch,
      sizeKb: meta.size,
      topics: meta.topics ?? [],
      language: meta.language ?? null,
      newcomerMergeRate: mergeRate(newcomer),
      newcomerPrSample: newcomer.length,
      medianFirstResponseHours: median(responseHours),
      responseSample: responseHours.length,
      pushedAt: meta.pushed_at ? new Date(meta.pushed_at) : null,
      hasContributing: Boolean(contributingUrl),
      hasLicense: Boolean(meta.license && meta.license.key !== "other") || Boolean(community?.files?.license),
      licenseSpdx:
        meta.license?.spdx_id && meta.license.spdx_id !== "NOASSERTION" ? meta.license.spdx_id : null,
      hasCoc: Boolean(community?.files?.code_of_conduct || community?.files?.code_of_conduct_file),
      prRestricted: restriction.restricted,
      prRestrictionReason: restriction.reason,
      aiPolicy: extractAiPolicy(contributing) ?? extractAiPolicy(readme ?? ""),
      assignmentRequired: requiresAssignment(contributing),
      hasDeepwiki,
      computedAt: now,
    };
    await this.repo.upsert(stats);
    return stats;
  }

  async deepwikiExists(repo: string): Promise<boolean> {
    try {
      const res = await this.httpFetch(`https://deepwiki.com/${repo}`, {
        method: "HEAD",
        redirect: "manual",
        signal: AbortSignal.timeout(3000),
      });
      return res.status === 200;
    } catch {
      return false;
    }
  }
}

const INACTIVE_DAYS = 90;

/** Merge Likelihood from a repo's stats; without `issue` only the repo-level parts are known. */
export function scoreFromStats(
  s: RepoStats,
  now: Date,
  issue?: { lastActivity: string; recentClaim: boolean },
): ScoreResult {
  return computeScore({
    newcomerMergeRate: s.newcomerMergeRate,
    newcomerSample: s.newcomerPrSample,
    medianFirstResponseHours: s.medianFirstResponseHours,
    daysSinceRepoActivity: s.pushedAt ? daysBetween(s.pushedAt, now) : null,
    daysSinceIssueActivity: issue ? daysBetween(issue.lastActivity, now) : null,
    hasContributing: s.hasContributing,
    hasLicense: s.hasLicense,
    hasCodeOfConduct: s.hasCoc,
    recentClaim: issue?.recentClaim ?? false,
  });
}

/** Hard filters at repo level (SPEC F2). Returns the reason to hide, or null. */
export function repoHiddenReason(s: RepoStats, now: Date): string | null {
  if (s.archived) return "archived";
  if (!s.pushedAt || now.getTime() - s.pushedAt.getTime() > INACTIVE_DAYS * 86_400_000) return "inactive";
  if (s.prRestricted) return "pr_restricted";
  return null;
}
