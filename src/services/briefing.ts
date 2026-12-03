import { utcDay, type Clock } from "../lib/async";
import { AppError, badRequest, notFound } from "../lib/errors";
import type { GitHubClient } from "../lib/github/client";
import type { GhComment, GhCommit, GhIssue, GhPull, GhRepo } from "../lib/github/types";
import type { BriefingLlm } from "../lib/llm/types";
import type { Logger } from "../lib/logger";
import { validateBriefing, type ValidatedBriefing } from "../domain/briefing";
import { extractContributionRules, type ContributionRules } from "../domain/repoRules";
import { parseIssueUrl, type IssueRef } from "../domain/urls";
import type { BriefUsageRepo, CacheRepo, EventsRepo } from "../repositories/misc";
import type { RepoStatsRepo } from "../repositories/repoStats";
import type { User } from "../repositories/users";
import { buildBriefingContext } from "./briefingContext";
import type { IssueSignalsService, IssueStatus } from "./issueSignals";

export interface SimilarPr {
  url: string;
  title: string;
  mergedAt: string;
  file: string;
}

export interface StoredBriefing extends ValidatedBriefing {
  issue: { url: string; repo: string; number: number; title: string; updatedAt: string };
  similar_prs: SimilarPr[];
  rules: ContributionRules;
  deepwiki_url: string | null;
  model: string;
  generated_at: string;
}

export interface BriefingResponse {
  briefing: StoredBriefing;
  cached: boolean;
  status: IssueStatus | null;
  remainingToday: number;
}

export class BriefingService {
  constructor(
    private readonly cache: CacheRepo,
    private readonly usage: BriefUsageRepo,
    private readonly events: EventsRepo,
    private readonly repoStats: RepoStatsRepo,
    private readonly signals: IssueSignalsService,
    private readonly llm: BriefingLlm,
    private readonly clock: Clock,
    private readonly logger: Logger,
    private readonly dailyLimit: number,
  ) {}

  async brief(user: User, gh: GitHubClient, url: string): Promise<BriefingResponse> {
    const ref = parseIssueUrl(url);
    if (!ref) throw badRequest("Use a GitHub issue URL like https://github.com/owner/repo/issues/123");
    const issue = await gh.getOrNull<GhIssue>(`/repos/${ref.fullName}/issues/${ref.number}`);
    if (!issue) throw notFound("Issue not found or not visible to you");
    if (issue.pull_request) throw badRequest("That URL is a pull request, not an issue");

    const status = await this.signals.check(gh, ref.url, issue);
    const day = utcDay(this.clock.now());
    const cached = await this.cache.getBriefing<StoredBriefing>(ref.url, issue.updated_at);
    if (cached) {
      return {
        briefing: cached,
        cached: true,
        status,
        remainingToday: this.dailyLimit - (await this.usage.used(user.id, day)),
      };
    }

    if (!(await this.usage.tryConsume(user.id, day, this.dailyLimit))) {
      throw new AppError(
        "rate_limited",
        `You've used all ${this.dailyLimit} briefings for today. Cached briefings still work.`,
      );
    }
    try {
      const briefing = await this.generate(gh, ref, issue);
      await this.cache.putBriefing(ref.url, issue.updated_at, briefing);
      await this.events.record(user.id, "briefed", ref.url, this.clock.now());
      return {
        briefing,
        cached: false,
        status,
        remainingToday: this.dailyLimit - (await this.usage.used(user.id, day)),
      };
    } catch (err) {
      await this.usage.refund(user.id, day);
      throw err;
    }
  }

  async generate(gh: GitHubClient, ref: IssueRef, issue: GhIssue): Promise<StoredBriefing> {
    const meta = await gh.getOrNull<GhRepo>(`/repos/${ref.fullName}`);
    if (!meta) throw notFound("Repository not found");
    const [ctx, comments] = await Promise.all([
      buildBriefingContext(
        gh,
        ref.fullName,
        { title: issue.title, body: issue.body ?? "" },
        { ref: meta.default_branch },
      ),
      gh.getOrNull<GhComment[]>(`/repos/${ref.fullName}/issues/${ref.number}/comments?per_page=30`),
    ]);
    const labels = issue.labels.map((l) => (typeof l === "string" ? l : l.name));
    const raw = await this.llm.generate({
      repo: ref.fullName,
      issue: {
        title: issue.title,
        body: issue.body ?? "",
        url: ref.url,
        labels,
        comments: (comments ?? []).map((c) => ({ author: c.user?.login ?? "unknown", body: c.body ?? "" })),
      },
      readme: ctx.readme,
      contributing: ctx.contributing,
      treePaths: ctx.treePaths,
      candidates: ctx.candidates.map((c) => ({
        path: c.path,
        reasons: c.reasons,
        snippet: ctx.snippets.get(c.path) ?? null,
      })),
    });
    const validated = validateBriefing(raw, ctx.treeSet);
    if (validated.dropped_paths.length)
      this.logger.info("briefing dropped invented paths", { url: ref.url, dropped: validated.dropped_paths });

    const stats = await this.repoStats.get(ref.fullName);
    return {
      ...validated,
      issue: {
        url: ref.url,
        repo: ref.fullName,
        number: ref.number,
        title: issue.title,
        updatedAt: issue.updated_at,
      },
      similar_prs: await this.similarMergedPrs(
        gh,
        ref.fullName,
        validated.likely_files.map((f) => f.path),
      ),
      rules: extractContributionRules(ctx.contributing),
      deepwiki_url: stats?.hasDeepwiki ? `https://deepwiki.com/${ref.fullName}` : null,
      model: this.llm.model,
      generated_at: this.clock.now().toISOString(),
    };
  }

  /** Up to 3 merged PRs that touched the likely files (SPEC F5), via commits?path= → associated PRs. */
  async similarMergedPrs(gh: GitHubClient, repo: string, files: string[]): Promise<SimilarPr[]> {
    const out = new Map<string, SimilarPr>();
    for (const file of files.slice(0, 2)) {
      const commits =
        (await gh.getOrNull<GhCommit[]>(
          `/repos/${repo}/commits?path=${encodeURIComponent(file)}&per_page=5`,
        )) ?? [];
      for (const commit of commits.slice(0, 3)) {
        if (out.size >= 3) break;
        const pulls = (await gh.getOrNull<GhPull[]>(`/repos/${repo}/commits/${commit.sha}/pulls`)) ?? [];
        for (const pr of pulls) {
          if (pr.merged_at && !out.has(pr.html_url))
            out.set(pr.html_url, { url: pr.html_url, title: pr.title, mergedAt: pr.merged_at, file });
        }
      }
    }
    return [...out.values()].slice(0, 3);
  }
}
