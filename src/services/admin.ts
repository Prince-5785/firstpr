import type { Clock } from "../lib/async";
import type { GitHubFactory } from "../lib/github/client";
import type { Logger } from "../lib/logger";
import type { EventsRepo, Funnel } from "../repositories/misc";
import type { RepoStatsRepo } from "../repositories/repoStats";
import type { RepoStatsService } from "./repoStats";

export class AdminService {
  constructor(
    private readonly events: EventsRepo,
    private readonly clock: Clock,
  ) {}

  funnel(): Promise<Funnel> {
    return this.events.funnel(this.clock.now());
  }
}

/** Cron (SPEC §6): recompute stats for the most-viewed repos with the app token, within a time budget. */
export class StatsRefreshService {
  constructor(
    private readonly repoStatsRepo: RepoStatsRepo,
    private readonly repoStats: RepoStatsService,
    private readonly github: GitHubFactory,
    private readonly clock: Clock,
    private readonly logger: Logger,
    private readonly appToken: string | undefined,
  ) {}

  async run(
    opts: { limit?: number; budgetMs?: number } = {},
  ): Promise<{ refreshed: number; failed: number; remaining: number }> {
    const limit = opts.limit ?? 500;
    const budgetMs = opts.budgetMs ?? 240_000;
    const start = this.clock.now().getTime();
    const repos = await this.repoStatsRepo.mostViewed(limit, new Date(start - 30 * 86_400_000));
    const gh = this.github(this.appToken);
    let refreshed = 0;
    let failed = 0;
    let i = 0;
    for (; i < repos.length; i++) {
      if (this.clock.now().getTime() - start > budgetMs) break;
      try {
        if (await this.repoStats.compute(gh, repos[i] as string)) refreshed++;
        else failed++;
      } catch (err) {
        failed++;
        this.logger.warn("cron stats refresh failed", { repo: repos[i], err });
      }
    }
    return { refreshed, failed, remaining: repos.length - i };
  }
}
