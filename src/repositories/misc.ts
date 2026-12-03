import type { Db } from "../lib/db/types";

export class ImpressionsRepo {
  constructor(private readonly db: Db) {}

  async record(userId: number, issueUrls: string[], kind: "shown" | "saved", at: Date): Promise<void> {
    if (issueUrls.length === 0) return;
    await this.db.query(
      `insert into issue_impressions (issue_url, user_id, kind, at)
       select u, $2, $3, $4 from unnest($1::text[]) as u`,
      [issueUrls, userId, kind, at.toISOString()],
    );
  }

  /** Distinct users that saved each issue since `since`. */
  async recentSaves(issueUrls: string[], since: Date): Promise<Map<string, number>> {
    if (issueUrls.length === 0) return new Map();
    const rows = await this.db.query<{ issue_url: string; n: number }>(
      `select issue_url, count(distinct user_id)::int as n from issue_impressions
       where kind = 'saved' and at >= $2 and issue_url = any($1::text[]) group by issue_url`,
      [issueUrls, since.toISOString()],
    );
    return new Map(rows.map((r) => [r.issue_url, r.n]));
  }
}

export class WatchlistRepo {
  constructor(private readonly db: Db) {}
  static readonly MAX = 10;

  async list(userId: number): Promise<string[]> {
    const rows = await this.db.query<{ repo: string }>(
      "select repo from watchlist where user_id = $1 order by created_at, repo",
      [userId],
    );
    return rows.map((r) => r.repo);
  }

  /** Adds atomically while enforcing the 10-repo cap. Returns false when the cap is reached. */
  async add(userId: number, repo: string): Promise<boolean> {
    const rows = await this.db.query(
      `insert into watchlist (user_id, repo)
       select $1, $2 where (select count(*) from watchlist where user_id = $1) < $3
       on conflict do nothing returning 1`,
      [userId, repo, WatchlistRepo.MAX],
    );
    if (rows.length > 0) return true;
    const exists = await this.db.query("select 1 from watchlist where user_id = $1 and repo = $2", [
      userId,
      repo,
    ]);
    return exists.length > 0;
  }

  async remove(userId: number, repo: string): Promise<void> {
    await this.db.query("delete from watchlist where user_id = $1 and lower(repo) = lower($2)", [
      userId,
      repo,
    ]);
  }
}

export class BriefUsageRepo {
  constructor(private readonly db: Db) {}

  /** Atomically consumes one briefing from today's quota. False when the limit is reached. */
  async tryConsume(userId: number, day: string, limit: number): Promise<boolean> {
    const rows = await this.db.query(
      `insert into brief_usage (user_id, day, count) values ($1, $2, 1)
       on conflict (user_id, day) do update set count = brief_usage.count + 1
       where brief_usage.count < $3 returning count`,
      [userId, day, limit],
    );
    return rows.length > 0;
  }

  /** Gives a consumed briefing back (generation failed). */
  async refund(userId: number, day: string): Promise<void> {
    await this.db.query(
      "update brief_usage set count = greatest(count - 1, 0) where user_id = $1 and day = $2",
      [userId, day],
    );
  }

  async used(userId: number, day: string): Promise<number> {
    const rows = await this.db.query<{ count: number }>(
      "select count from brief_usage where user_id = $1 and day = $2",
      [userId, day],
    );
    return rows[0]?.count ?? 0;
  }
}

export type EventKind = "sign_up" | "saved" | "claimed" | "pr_opened" | "merged" | "briefed";

export interface Funnel {
  signUps: number;
  saved: number;
  claimed: number;
  prOpened: number;
  merged: number;
  briefed: number;
  weeklyActive: number;
  issuesShown: number;
  feedbackUp: number;
  feedbackDown: number;
  /** SPEC §12: does the score predict merges? */
  medianSavedScore: number | null;
  savedWithPrMergeRate: number | null;
  medianScoreMerged: number | null;
  medianScoreNotMerged: number | null;
  /** SPEC §12 maintainer health. */
  claimsAbandonedShare: number | null;
  maxSavesPerIssueLast7d: number;
}

export class EventsRepo {
  constructor(private readonly db: Db) {}

  async record(userId: number | null, kind: EventKind, issueUrl: string | null, at: Date): Promise<void> {
    await this.db.query("insert into events (user_id, kind, issue_url, at) values ($1, $2, $3, $4)", [
      userId,
      kind,
      issueUrl,
      at.toISOString(),
    ]);
  }

  /** Funnel by distinct users (PROOF_PLAN §3): sign-ups → saved → claimed → opened PR → merged. */
  async funnel(now: Date): Promise<Funnel> {
    const rows = await this.db.query<{ kind: string; n: number }>(
      "select kind, count(distinct user_id)::int as n from events group by kind",
    );
    const by = new Map(rows.map((r) => [r.kind, r.n]));
    const [wau] = await this.db.query<{ n: number }>(
      `select count(distinct user_id)::int as n from (
         select user_id, at from events union all select user_id, at from issue_impressions
       ) a where at >= $1::timestamptz - interval '7 days'`,
      [now.toISOString()],
    );
    const [shown] = await this.db.query<{ n: number }>(
      "select count(*)::int as n from issue_impressions where kind = 'shown'",
    );
    const fb = await this.db.query<{ helpful: boolean; n: number }>(
      "select helpful, count(*)::int as n from briefing_feedback group by helpful",
    );
    const [scores] = await this.db.query<{
      all: number | null;
      merged: number | null;
      not_merged: number | null;
      with_pr: number;
      merged_n: number;
    }>(
      `select percentile_cont(0.5) within group (order by score) as all,
              percentile_cont(0.5) within group (order by score) filter (where status = 'merged') as merged,
              percentile_cont(0.5) within group (order by score) filter (where status = 'closed') as not_merged,
              count(*) filter (where status in ('merged', 'closed'))::int as with_pr,
              count(*) filter (where status = 'merged')::int as merged_n
       from saved_issues where score is not null`,
    );
    // A claim is abandoned when the user archived it, or held it 14+ days, without opening a PR.
    const [claims] = await this.db.query<{ claimed: number; abandoned: number }>(
      `select count(*)::int as claimed,
              count(*) filter (where pr_url is null and (status = 'archived'
                or (status = 'claimed' and claimed_at < $1::timestamptz - interval '14 days')))::int as abandoned
       from saved_issues where claimed_at is not null`,
      [now.toISOString()],
    );
    const [swarm] = await this.db.query<{ n: number | null }>(
      `select max(n)::int as n from (
         select count(distinct user_id) as n from issue_impressions
         where kind = 'saved' and at >= $1::timestamptz - interval '7 days' group by issue_url) x`,
      [now.toISOString()],
    );
    return {
      signUps: by.get("sign_up") ?? 0,
      saved: by.get("saved") ?? 0,
      claimed: by.get("claimed") ?? 0,
      prOpened: by.get("pr_opened") ?? 0,
      merged: by.get("merged") ?? 0,
      briefed: by.get("briefed") ?? 0,
      weeklyActive: wau?.n ?? 0,
      issuesShown: shown?.n ?? 0,
      feedbackUp: fb.find((f) => f.helpful)?.n ?? 0,
      feedbackDown: fb.find((f) => !f.helpful)?.n ?? 0,
      medianSavedScore: scores?.all ?? null,
      savedWithPrMergeRate: scores && scores.with_pr > 0 ? scores.merged_n / scores.with_pr : null,
      medianScoreMerged: scores?.merged ?? null,
      medianScoreNotMerged: scores?.not_merged ?? null,
      claimsAbandonedShare: claims && claims.claimed > 0 ? claims.abandoned / claims.claimed : null,
      maxSavesPerIssueLast7d: swarm?.n ?? 0,
    };
  }
}

export class FeedbackRepo {
  constructor(private readonly db: Db) {}

  async put(userId: number, issueUrl: string, helpful: boolean, at: Date): Promise<void> {
    await this.db.query(
      `insert into briefing_feedback (user_id, issue_url, helpful, at) values ($1, $2, $3, $4)
       on conflict (user_id, issue_url) do update set helpful = excluded.helpful, at = excluded.at`,
      [userId, issueUrl, helpful, at.toISOString()],
    );
  }
}

/** Generic JSON caches with a TTL (search results, issue timeline signals, briefings). */
export class CacheRepo {
  constructor(private readonly db: Db) {}

  async getSearch<T>(
    key: string,
    maxAgeMs: number,
    now: Date,
  ): Promise<{ value: T; fetchedAt: Date } | null> {
    const rows = await this.db.query<{ json: T; fetched_at: Date }>(
      "select json, fetched_at from search_cache where key = $1 and fetched_at > $2",
      [key, new Date(now.getTime() - maxAgeMs).toISOString()],
    );
    return rows[0] ? { value: rows[0].json, fetchedAt: rows[0].fetched_at } : null;
  }

  async putSearch(key: string, value: unknown, now: Date): Promise<void> {
    await this.db.query(
      `insert into search_cache (key, json, fetched_at) values ($1, $2, $3)
       on conflict (key) do update set json = excluded.json, fetched_at = excluded.fetched_at`,
      [key, JSON.stringify(value), now.toISOString()],
    );
  }

  async getSignals<T>(
    urls: string[],
    maxAgeMs: number,
    now: Date,
  ): Promise<Map<string, { value: T; fetchedAt: Date }>> {
    if (urls.length === 0) return new Map();
    const rows = await this.db.query<{ issue_url: string; json: T; fetched_at: Date }>(
      "select issue_url, json, fetched_at from issue_signals where issue_url = any($1::text[]) and fetched_at > $2",
      [urls, new Date(now.getTime() - maxAgeMs).toISOString()],
    );
    return new Map(rows.map((r) => [r.issue_url, { value: r.json, fetchedAt: r.fetched_at }]));
  }

  async putSignals(url: string, value: unknown, now: Date): Promise<void> {
    await this.db.query(
      `insert into issue_signals (issue_url, json, fetched_at) values ($1, $2, $3)
       on conflict (issue_url) do update set json = excluded.json, fetched_at = excluded.fetched_at`,
      [url, JSON.stringify(value), now.toISOString()],
    );
  }

  async getBriefing<T>(issueUrl: string, issueUpdatedAt: string): Promise<T | null> {
    const rows = await this.db.query<{ json: T }>(
      "select json from briefings where issue_url = $1 and issue_updated_at = $2",
      [issueUrl, issueUpdatedAt],
    );
    return rows[0]?.json ?? null;
  }

  async putBriefing(issueUrl: string, issueUpdatedAt: string, value: unknown): Promise<void> {
    await this.db.query(
      `insert into briefings (issue_url, issue_updated_at, json) values ($1, $2, $3)
       on conflict (issue_url, issue_updated_at) do update set json = excluded.json`,
      [issueUrl, issueUpdatedAt, JSON.stringify(value)],
    );
  }
}
