import { createPgliteDb } from "@/lib/db/pglite";
import { migrate } from "@/lib/db/migrate";
import type { Db } from "@/lib/db/types";

/** Fresh in-memory Postgres with the real migrations applied. */
export async function createTestDb(): Promise<Db> {
  const db = await createPgliteDb();
  await migrate(db);
  return db;
}

const TABLES = [
  "events",
  "briefing_feedback",
  "brief_usage",
  "watchlist",
  "issue_impressions",
  "saved_issues",
  "briefings",
  "repo_stats",
  "search_cache",
  "issue_signals",
  "users",
];

/** Clean state between tests without paying for a new database. */
export async function resetDb(db: Db): Promise<void> {
  await db.exec(`truncate ${TABLES.join(", ")} restart identity cascade`);
}
