import { systemClock, type Clock } from "./lib/async";
import { getConfig, requireValue, type AppConfig } from "./lib/config";
import { decryptSecret } from "./lib/crypto";
import type { Db } from "./lib/db/types";
import { AppError } from "./lib/errors";
import { EtagCache, GitHubClient, type GitHubFactory } from "./lib/github/client";
import { createBriefingLlm } from "./lib/llm";
import type { BriefingLlm } from "./lib/llm/types";
import { createLogger, type Logger } from "./lib/logger";
import { createResendMailer, disabledMailer, type Mailer } from "./lib/mailer";
import {
  BriefUsageRepo,
  CacheRepo,
  EventsRepo,
  FeedbackRepo,
  ImpressionsRepo,
  WatchlistRepo,
} from "./repositories/misc";
import { RepoStatsRepo } from "./repositories/repoStats";
import { SavedIssuesRepo } from "./repositories/savedIssues";
import { UsersRepo, type User } from "./repositories/users";
import { AdminService, StatsRefreshService } from "./services/admin";
import { BriefingService } from "./services/briefing";
import { FinderService } from "./services/finder";
import { IssueSignalsService } from "./services/issueSignals";
import { ProfileService } from "./services/profile";
import { RepoStatsService } from "./services/repoStats";
import { TrackerService } from "./services/tracker";
import { DigestService, WatchlistService } from "./services/watchlist";

export interface ContainerDeps {
  db: Db;
  config: AppConfig;
  logger: Logger;
  github: GitHubFactory;
  llm: BriefingLlm;
  mailer: Mailer;
  httpFetch: typeof fetch;
  clock: Clock;
  /** Resolves the signed-in user's id from the session; injected so tests don't need Auth.js. */
  sessionUserId: () => Promise<number | null>;
}

export function createContainer(deps: ContainerDeps) {
  const { db, config, logger, clock } = deps;
  const repos = {
    users: new UsersRepo(db),
    repoStats: new RepoStatsRepo(db),
    saved: new SavedIssuesRepo(db),
    impressions: new ImpressionsRepo(db),
    watchlist: new WatchlistRepo(db),
    usage: new BriefUsageRepo(db),
    events: new EventsRepo(db),
    feedback: new FeedbackRepo(db),
    cache: new CacheRepo(db),
  };
  const repoStats = new RepoStatsService(repos.repoStats, deps.httpFetch, clock, logger);
  const signals = new IssueSignalsService(repos.cache, clock, logger);
  const services = {
    repoStats,
    signals,
    finder: new FinderService(repos.cache, repos.impressions, repoStats, signals, clock, logger),
    briefing: new BriefingService(
      repos.cache,
      repos.usage,
      repos.events,
      repos.repoStats,
      signals,
      deps.llm,
      clock,
      logger,
      config.BRIEFING_DAILY_LIMIT,
    ),
    tracker: new TrackerService(
      repos.saved,
      repos.impressions,
      repos.events,
      signals,
      repos.repoStats,
      clock,
    ),
    profile: new ProfileService(repos.users, {
      mailer: deps.mailer,
      clock,
      logger,
      appUrl: config.APP_URL,
      secret: config.AUTH_SECRET ?? config.CRON_SECRET ?? "",
    }),
    watchlist: new WatchlistService(repos.watchlist),
    digest: new DigestService(
      repos.users,
      repos.watchlist,
      repoStats,
      deps.github,
      deps.mailer,
      clock,
      logger,
      {
        appToken: config.GITHUB_APP_TOKEN,
        appUrl: config.APP_URL,
        secret: config.AUTH_SECRET ?? config.CRON_SECRET ?? "",
      },
    ),
    admin: new AdminService(repos.events, clock),
    statsRefresh: new StatsRefreshService(
      repos.repoStats,
      repoStats,
      deps.github,
      clock,
      logger,
      config.GITHUB_APP_TOKEN,
    ),
  };

  /** GitHub client acting as the user: their own token, so rate limits scale with users (SPEC §8). */
  const githubFor = (user: User): GitHubClient => {
    if (!user.accessTokenEnc) throw new AppError("unauthorized", "Sign in again to reconnect GitHub");
    try {
      return deps.github(decryptSecret(user.accessTokenEnc, requireValue(config, "TOKEN_ENCRYPTION_KEY")));
    } catch (err) {
      logger.error("token decrypt failed", { user: user.id, err });
      throw new AppError("unauthorized", "Sign in again to reconnect GitHub");
    }
  };

  return { ...deps, repos, services, githubFor };
}

export type Container = ReturnType<typeof createContainer>;

const unconfiguredLlm: BriefingLlm = {
  model: "none",
  async generate() {
    throw new AppError(
      "upstream_error",
      "AI briefings are not configured (set GEMINI_API_KEY or ANTHROPIC_API_KEY)",
    );
  },
};

let current: Promise<Container> | undefined;

export async function buildProductionContainer(config = getConfig()): Promise<Container> {
  const { createPgDb } = await import("./lib/db/pg");
  const logger = createLogger(config.LOG_LEVEL);
  const etagCache = new EtagCache();
  return createContainer({
    db: createPgDb(requireValue(config, "DATABASE_URL"), config.DATABASE_CA_CERT),
    config,
    logger,
    github: (token) => new GitHubClient({ token, etagCache, logger }),
    llm: createBriefingLlm(config) ?? unconfiguredLlm,
    mailer: config.RESEND_API_KEY
      ? createResendMailer(config.RESEND_API_KEY, config.DIGEST_FROM_EMAIL)
      : disabledMailer,
    httpFetch: fetch,
    clock: systemClock,
    sessionUserId: async () => {
      const { auth } = await import("./auth");
      const session = await auth();
      const id = Number(session?.user?.id);
      return Number.isInteger(id) && id > 0 ? id : null;
    },
  });
}

/** One container per process: concurrent cold requests share one build, and a failed build is retried. */
export function getContainer(): Promise<Container> {
  current ??= buildProductionContainer().catch((err: unknown) => {
    current = undefined;
    throw err;
  });
  return current;
}

/** Tests inject a container built on PGlite and fake GitHub/LLM. */
export function setContainer(c: Container | undefined): void {
  current = c && Promise.resolve(c);
}
