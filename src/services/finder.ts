import { z } from "zod";
import type { Clock } from "../lib/async";
import type { GitHubClient } from "../lib/github/client";
import type { GhIssue, GhSearchResult } from "../lib/github/types";
import type { Logger } from "../lib/logger";
import { rankForUser, SWARM_WINDOW_DAYS } from "../domain/antiSwarm";
import { isCrowded } from "../domain/claims";
import { estimateDifficulty, type DifficultyResult } from "../domain/difficulty";
import { computeScore, daysBetween, type ScorePart } from "../domain/score";
import { issueUrl, repoFromApiUrl } from "../domain/urls";
import type { CacheRepo, ImpressionsRepo } from "../repositories/misc";
import type { RepoStats } from "../repositories/repoStats";
import type { User } from "../repositories/users";
import type { IssueSignalsService } from "./issueSignals";
import { repoHiddenReason, type RepoStatsService } from "./repoStats";

export const BEGINNER_LABELS = ["good first issue", "beginner", "easy", "first-timers-only"];
export const EXTRA_LABELS = ["help wanted"];
export const SEARCH_TTL_MS = 10 * 60_000;
/** The fast first response accepts searches up to this old: the 6-hourly cron keeps common languages warm. */
export const STALE_SEARCH_MS = 7 * 3_600_000;
/** Languages whose default search the cron re-runs. */
export const WARM_LANGUAGES = 10;
const SIGNAL_CHECK_LIMIT = 40;
const RESULT_LIMIT = 30;

/**
 * Repos whose stats are computed before the first response. The rest come back as `pendingRepos` and the
 * browser fills them in parallel. Measured cold: 20 repos took ~25 s before anything showed.
 */
export const FINDER_SYNC_REPOS = 6;

export const finderQuerySchema = z.object({
  tab: z.enum(["for-you", "all"]).default("for-you"),
  lang: z.string().trim().max(30).optional(),
  topic: z.string().trim().max(50).optional(),
  difficulty: z.enum(["easy", "medium", "hard"]).optional(),
  minScore: z.coerce.number().int().min(0).max(100).optional(),
  minStars: z.coerce.number().int().min(0).optional(),
  maxStars: z.coerce.number().int().min(0).optional(),
  labels: z.enum(["beginner", "all"]).default("beginner"),
  hideCrowded: z
    .union([z.boolean(), z.enum(["true", "false", "1", "0"])])
    .transform((v) => v === true || v === "true" || v === "1")
    .default(false),
  // "fast": stale-OK searches, cached repo stats and cached claim checks only, so cards show at once; the browser then asks
  // for "full". API clients that send nothing get "full", the complete answer.
  phase: z.enum(["fast", "full"]).default("full"),
});
export type FinderQuery = z.infer<typeof finderQuerySchema>;

export interface IssueCard {
  url: string;
  repo: string;
  number: number;
  title: string;
  labels: string[];
  createdAt: string;
  updatedAt: string;
  ageHours: number;
  comments: number;
  pending: boolean;
  score: number | null;
  scoreParts: ScorePart[];
  difficulty: DifficultyResult;
  competition: { claimants: number; crowded: boolean };
  license: string | null;
  noLicense: boolean;
  aiPolicy: string | null;
  assignmentRequired: boolean;
  stars: number | null;
  topics: string[];
  lastActivityAt: string;
  /** null: claims and linked PRs not checked yet (fast phase). */
  checkedAt: string | null;
  demoted: boolean;
}

export interface FinderResult {
  issues: IssueCard[];
  pendingRepos: string[];
  hidden: Record<string, number>;
  languages: string[];
  topicFallback: boolean;
  /** false: some searches were stale or some cards unchecked; ask again with phase=full. */
  complete: boolean;
}

export function buildSearchQuery(lang: string, labels: string[], now: Date): string {
  const since = new Date(now.getTime() - 60 * 86_400_000).toISOString().slice(0, 10);
  const labelQ = labels.map((l) => `"${l}"`).join(",");
  return `is:issue is:open no:assignee -linked:pr archived:false label:${labelQ} language:"${lang}" updated:>${since}`;
}

function searchKey(lang: string, labelSet: FinderQuery["labels"]): string {
  return `issues:v1:${lang.toLowerCase()}:${labelSet}`;
}

function labelNames(issue: GhIssue): string[] {
  return issue.labels.map((l) => (typeof l === "string" ? l : l.name));
}

export class FinderService {
  constructor(
    private readonly cache: CacheRepo,
    private readonly impressions: ImpressionsRepo,
    private readonly repoStats: RepoStatsService,
    private readonly signals: IssueSignalsService,
    private readonly clock: Clock,
    private readonly logger: Logger,
  ) {}

  private async search(
    gh: GitHubClient,
    lang: string,
    labelSet: FinderQuery["labels"],
    maxAgeMs = SEARCH_TTL_MS,
  ): Promise<{ items: GhIssue[]; fresh: boolean }> {
    const now = this.clock.now();
    const hit = await this.cache.getSearch<GhIssue[]>(searchKey(lang, labelSet), maxAgeMs, now);
    if (hit) return { items: hit.value, fresh: now.getTime() - hit.fetchedAt.getTime() <= SEARCH_TTL_MS };
    return { items: await this.fetchSearch(gh, lang, labelSet), fresh: true };
  }

  private async fetchSearch(gh: GitHubClient, lang: string, labelSet: FinderQuery["labels"]) {
    const now = this.clock.now();
    const labels = labelSet === "all" ? [...BEGINNER_LABELS, ...EXTRA_LABELS] : BEGINNER_LABELS;
    const q = encodeURIComponent(buildSearchQuery(lang, labels, now));
    const res = await gh.getOrNull<GhSearchResult<GhIssue>>(
      `/search/issues?q=${q}&sort=updated&order=desc&per_page=50`,
    );
    const items = res?.items ?? [];
    await this.cache.putSearch(searchKey(lang, labelSet), items, now);
    return items;
  }

  /** Cron: re-run the default search for the given languages so the fast phase rarely waits on GitHub. */
  async warm(gh: GitHubClient, languages: string[]): Promise<{ warmed: number; failed: number }> {
    let warmed = 0;
    let failed = 0;
    for (const lang of languages) {
      try {
        await this.fetchSearch(gh, lang, "beginner");
        warmed++;
      } catch (err) {
        failed++;
        this.logger.warn("search warm failed", { lang, err });
      }
    }
    return { warmed, failed };
  }

  async find(user: User, gh: GitHubClient, q: FinderQuery): Promise<FinderResult> {
    const now = this.clock.now();
    const languages = q.lang ? [q.lang] : user.languages.slice(0, 5);
    const hidden: Record<string, number> = {};
    const hide = (reason: string) => (hidden[reason] = (hidden[reason] ?? 0) + 1);
    if (languages.length === 0)
      return { issues: [], pendingRepos: [], hidden, languages, topicFallback: false, complete: true };

    const fast = q.phase === "fast";
    const results = await Promise.all(
      languages.map((l) => this.search(gh, l, q.labels, fast ? STALE_SEARCH_MS : SEARCH_TTL_MS)),
    );
    const byUrl = new Map<string, GhIssue>();
    for (const issue of results.flatMap((r) => r.items)) {
      if (issue.pull_request || issue.state !== "open") continue;
      if (issue.assignee || (issue.assignees?.length ?? 0) > 0) {
        hide("assigned");
        continue;
      }
      byUrl.set(issue.html_url, issue);
    }
    const issues = [...byUrl.values()];
    const stats = await this.repoStats.getOrCompute(
      gh,
      issues.map((i) => repoFromApiUrl(i.repository_url)),
      fast ? 0 : FINDER_SYNC_REPOS,
    );

    // Repo-level hard filters, then a preliminary repo-only score to pick which issues get a timeline check.
    const candidates: { issue: GhIssue; repo: string; stats: RepoStats | undefined; prelim: number }[] = [];
    for (const issue of issues) {
      const repo = repoFromApiUrl(issue.repository_url);
      const s = stats.get(repo.toLowerCase());
      if (s) {
        const reason = repoHiddenReason(s, now);
        if (reason) {
          hide(reason);
          continue;
        }
      }
      const prelim = s ? this.score(issue, s, null, now).score : 50;
      candidates.push({ issue, repo, stats: s, prelim });
    }
    candidates.sort((a, b) => b.prelim - a.prelim);
    const checked = candidates.slice(0, SIGNAL_CHECK_LIMIT);
    const signals = await this.signals.signalsFor(
      gh,
      checked.map((c) => ({ url: issueUrl(c.repo, c.issue.number), repo: c.repo, number: c.issue.number })),
      fast ? 0 : undefined,
    );

    const cards: IssueCard[] = [];
    for (const c of checked) {
      const url = issueUrl(c.repo, c.issue.number);
      const sig = signals.get(url);
      if (sig?.signals.linkedOpenPr) {
        hide("linked_pr");
        continue;
      }
      const lastActivity = sig?.signals.lastCommentAt ?? c.issue.updated_at;
      const scored = c.stats
        ? this.score(c.issue, c.stats, sig?.signals.recentClaim ?? null, now, lastActivity)
        : null;
      cards.push({
        url,
        repo: c.repo,
        number: c.issue.number,
        title: c.issue.title,
        labels: labelNames(c.issue),
        createdAt: c.issue.created_at,
        updatedAt: c.issue.updated_at,
        ageHours: Math.round(daysBetween(c.issue.created_at, now) * 24),
        comments: c.issue.comments,
        pending: !c.stats,
        score: scored?.score ?? null,
        scoreParts: scored?.parts ?? [],
        difficulty: estimateDifficulty({
          labels: labelNames(c.issue),
          body: c.issue.body ?? "",
          comments: c.issue.comments,
          repoSizeKb: c.stats?.sizeKb ?? 0,
        }),
        competition: sig
          ? { claimants: sig.signals.claimants.length, crowded: isCrowded(sig.signals) }
          : { claimants: 0, crowded: false },
        license: c.stats?.licenseSpdx ?? null,
        noLicense: c.stats ? !c.stats.hasLicense : false,
        aiPolicy: c.stats?.aiPolicy ?? null,
        assignmentRequired: c.stats?.assignmentRequired ?? false,
        stars: c.stats?.stars ?? null,
        topics: c.stats?.topics ?? [],
        lastActivityAt: lastActivity,
        checkedAt: !sig
          ? null
          : sig.checkedAt instanceof Date
            ? sig.checkedAt.toISOString()
            : String(sig.checkedAt),
        demoted: false,
      });
    }

    let filtered = cards.filter((card) => {
      if (q.difficulty && card.difficulty.level !== q.difficulty) return false;
      if (q.minScore !== undefined && (card.score ?? 0) < q.minScore) return false;
      if (q.minStars !== undefined && card.stars !== null && card.stars < q.minStars) return false;
      if (q.maxStars !== undefined && card.stars !== null && card.stars > q.maxStars) return false;
      if (q.topic && !card.topics.includes(q.topic.toLowerCase())) return false;
      if (q.hideCrowded && card.competition.crowded) return false;
      return true;
    });
    if (!q.difficulty && user.difficulty !== "any") {
      const pref = filtered.filter((c) => c.difficulty.level === user.difficulty);
      if (pref.length > 0) filtered = pref;
    }

    // "For You": repos sharing a topic with the user's starred topics; fall back to all when none match.
    let topicFallback = false;
    if (q.tab === "for-you" && user.topics.length > 0 && !q.topic) {
      const mine = new Set(user.topics.map((t) => t.toLowerCase()));
      const matching = filtered.filter((c) => c.topics.some((t) => mine.has(t)));
      if (matching.length > 0) filtered = matching;
      else topicFallback = true;
    }

    const saves = await this.impressions.recentSaves(
      filtered.map((c) => c.url),
      new Date(now.getTime() - SWARM_WINDOW_DAYS * 86_400_000),
    );
    const ranked = rankForUser(
      filtered.map((c) => ({
        ...c,
        score: c.score ?? 50,
        recentSaves: saves.get(c.url) ?? 0,
        crowded: c.competition.crowded,
        card: c,
      })),
      String(user.id),
    )
      .slice(0, RESULT_LIMIT)
      .map((r) => ({ ...r.card, demoted: r.demoted }));

    await this.impressions.record(
      user.id,
      ranked.map((c) => c.url),
      "shown",
      now,
    );
    const pendingRepos = [...new Set(ranked.filter((c) => c.pending).map((c) => c.repo))];
    this.logger.debug("finder", { user: user.id, shown: ranked.length, hidden });
    const complete = results.every((r) => r.fresh) && ranked.every((c) => c.checkedAt !== null);
    return { issues: ranked, pendingRepos, hidden, languages, topicFallback, complete };
  }

  score(issue: GhIssue, s: RepoStats, recentClaim: boolean | null, now: Date, lastActivity?: string) {
    return computeScore({
      newcomerMergeRate: s.newcomerMergeRate,
      newcomerSample: s.newcomerPrSample,
      medianFirstResponseHours: s.medianFirstResponseHours,
      daysSinceRepoActivity: s.pushedAt ? daysBetween(s.pushedAt, now) : null,
      daysSinceIssueActivity: daysBetween(lastActivity ?? issue.updated_at, now),
      hasContributing: s.hasContributing,
      hasLicense: s.hasLicense,
      hasCodeOfConduct: s.hasCoc,
      recentClaim: recentClaim ?? false,
    });
  }
}
