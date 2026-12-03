import type { Clock } from "../lib/async";
import type { GitHubClient } from "../lib/github/client";
import type { GhIssue, GhTimelineEvent } from "../lib/github/types";
import type { Logger } from "../lib/logger";
import { analyseTimeline, type IssueSignals } from "../domain/claims";
import { parseIssueUrl } from "../domain/urls";
import type { CacheRepo } from "../repositories/misc";

const SIGNALS_TTL_MS = 30 * 60_000;

export interface IssueStatus {
  url: string;
  available: boolean;
  reason: "assigned" | "closed" | "linked_pr" | null;
  assignees: string[];
  linkedPr: string | null;
  title: string;
  updatedAt: string;
  checkedAt: string;
  signals: IssueSignals;
}

/** Timeline-derived signals (claims, linked PRs) with a short shared cache, and the live re-check (SPEC F2). */
export class IssueSignalsService {
  constructor(
    private readonly cache: CacheRepo,
    private readonly clock: Clock,
    private readonly logger: Logger,
  ) {}

  // shortcut: reads the first 100 timeline events only; issues with longer timelines are rare among beginner issues.
  private async fetchTimeline(gh: GitHubClient, repo: string, number: number): Promise<GhTimelineEvent[]> {
    return (
      (await gh.getOrNull<GhTimelineEvent[]>(`/repos/${repo}/issues/${number}/timeline?per_page=100`)) ?? []
    );
  }

  async signalsFor(
    gh: GitHubClient,
    issues: { url: string; repo: string; number: number }[],
    maxFetch = Infinity,
  ): Promise<Map<string, { signals: IssueSignals; checkedAt: Date }>> {
    const now = this.clock.now();
    const cached = await this.cache.getSignals<IssueSignals>(
      issues.map((i) => i.url),
      SIGNALS_TTL_MS,
      now,
    );
    const out = new Map<string, { signals: IssueSignals; checkedAt: Date }>();
    for (const [url, hit] of cached) out.set(url, { signals: hit.value, checkedAt: hit.fetchedAt });
    const missing = issues.filter((i) => !out.has(i.url)).slice(0, maxFetch);
    // All at once: callers pass at most 40, well under GitHub's 100 concurrent requests per token.
    // One failed read leaves that card unchecked (the UI says so) instead of failing the whole list.
    await Promise.all(
      missing.map(async (i) => {
        try {
          const signals = analyseTimeline(await this.fetchTimeline(gh, i.repo, i.number), now, i.repo);
          await this.cache.putSignals(i.url, signals, now);
          out.set(i.url, { signals, checkedAt: now });
        } catch (err) {
          this.logger.warn("timeline check failed", { url: i.url, err });
        }
      }),
    );
    return out;
  }

  /**
   * Live re-check with the user's token: assignee, state, linked open PRs. Never cached.
   * Pass `fetched` when the caller has just loaded the issue, to skip a second request.
   */
  async check(gh: GitHubClient, url: string, fetched?: GhIssue): Promise<IssueStatus | null> {
    const ref = parseIssueUrl(url);
    if (!ref) return null;
    const now = this.clock.now();
    const issue = fetched ?? (await gh.getOrNull<GhIssue>(`/repos/${ref.fullName}/issues/${ref.number}`));
    if (!issue || issue.pull_request) return null;
    const signals = analyseTimeline(
      await this.fetchTimeline(gh, ref.fullName, ref.number),
      now,
      ref.fullName,
    );
    await this.cache.putSignals(ref.url, signals, now);
    const assignees = (issue.assignees ?? (issue.assignee ? [issue.assignee] : [])).map((a) => a.login);
    const reason =
      issue.state !== "open"
        ? "closed"
        : assignees.length
          ? "assigned"
          : signals.linkedOpenPr
            ? "linked_pr"
            : null;
    return {
      url: ref.url,
      available: reason === null,
      reason,
      assignees,
      linkedPr: signals.linkedOpenPr,
      title: issue.title,
      updatedAt: issue.updated_at,
      checkedAt: now.toISOString(),
      signals,
    };
  }
}
