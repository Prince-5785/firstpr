import type { Db } from "../lib/db/types";

export type SavedStatus = "saved" | "claimed" | "pr_open" | "merged" | "closed" | "archived";

export interface SavedIssue {
  userId: number;
  issueUrl: string;
  repo: string;
  title: string;
  status: SavedStatus;
  prUrl: string | null;
  claimedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
  score: number | null;
}

interface Row {
  user_id: number;
  issue_url: string;
  repo: string;
  title: string;
  status: SavedStatus;
  pr_url: string | null;
  claimed_at: Date | null;
  created_at: Date;
  updated_at: Date;
  score: number | null;
}

const toSaved = (r: Row): SavedIssue => ({
  userId: r.user_id,
  issueUrl: r.issue_url,
  repo: r.repo,
  title: r.title,
  status: r.status,
  prUrl: r.pr_url,
  claimedAt: r.claimed_at,
  createdAt: r.created_at,
  updatedAt: r.updated_at,
  score: r.score,
});

export class SavedIssuesRepo {
  constructor(private readonly db: Db) {}

  async list(userId: number): Promise<SavedIssue[]> {
    const rows = await this.db.query<Row>(
      "select * from saved_issues where user_id = $1 order by updated_at desc",
      [userId],
    );
    return rows.map(toSaved);
  }

  async get(userId: number, issueUrl: string): Promise<SavedIssue | null> {
    const rows = await this.db.query<Row>(
      "select * from saved_issues where user_id = $1 and issue_url = $2",
      [userId, issueUrl],
    );
    return rows[0] ? toSaved(rows[0]) : null;
  }

  /** Returns true when the issue was newly saved. Re-saving an archived issue revives it. */
  async save(
    userId: number,
    issueUrl: string,
    repo: string,
    title: string,
    now: Date,
    score: number | null = null,
  ): Promise<boolean> {
    const rows = await this.db.query<{ inserted: boolean }>(
      `insert into saved_issues (user_id, issue_url, repo, title, created_at, updated_at, score)
       values ($1, $2, $3, $4, $5, $5, $6)
       on conflict (user_id, issue_url) do update set
         status = case when saved_issues.status = 'archived' then 'saved' else saved_issues.status end,
         title = excluded.title, updated_at = excluded.updated_at
       returning (xmax = 0) as inserted`,
      [userId, issueUrl, repo, title, now.toISOString(), score],
    );
    return Boolean(rows[0]?.inserted);
  }

  async setStatus(
    userId: number,
    issueUrl: string,
    status: SavedStatus,
    now: Date,
    prUrl?: string | null,
  ): Promise<SavedIssue | null> {
    const rows = await this.db.query<Row>(
      `update saved_issues set status = $3, updated_at = $4,
         claimed_at = case when $3 = 'claimed' then $4::timestamptz else claimed_at end,
         pr_url = coalesce($5, pr_url)
       where user_id = $1 and issue_url = $2 returning *`,
      [userId, issueUrl, status, now.toISOString(), prUrl ?? null],
    );
    return rows[0] ? toSaved(rows[0]) : null;
  }

  async remove(userId: number, issueUrl: string): Promise<boolean> {
    const rows = await this.db.query(
      "delete from saved_issues where user_id = $1 and issue_url = $2 returning 1",
      [userId, issueUrl],
    );
    return rows.length > 0;
  }
}
