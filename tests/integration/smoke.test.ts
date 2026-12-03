import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestDb } from "../helpers/db";
import { migrate } from "@/lib/db/migrate";
import type { Db } from "@/lib/db/types";

describe("database baseline", () => {
  let db: Db;
  beforeAll(async () => {
    db = await createTestDb();
  });
  afterAll(() => db.close());

  it("applies every migration and is idempotent", async () => {
    const rows = await db.query<{ name: string }>("select name from schema_migrations");
    expect(rows.map((r) => r.name)).toContain("001_init.sql");
    expect(await migrate(db)).toEqual([]);
  });

  it("creates all spec tables", async () => {
    const rows = await db.query<{ table_name: string }>(
      "select table_name from information_schema.tables where table_schema = 'public'",
    );
    const names = rows.map((r) => r.table_name);
    for (const t of [
      "users",
      "repo_stats",
      "briefings",
      "saved_issues",
      "issue_impressions",
      "watchlist",
      "brief_usage",
    ]) {
      expect(names).toContain(t);
    }
  });
});
