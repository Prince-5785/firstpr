import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { Db } from "@/lib/db/types";
import { buildTestContainer, signIn, type TestEnv } from "../helpers/container";
import { createTestDb, resetDb } from "../helpers/db";
import { ghIssue } from "../helpers/factories";

let db: Db;
let env: TestEnv;
beforeAll(async () => {
  db = await createTestDb();
});
afterAll(() => db.close());
beforeEach(async () => {
  await resetDb(db);
  env = buildTestContainer(db, [
    {
      match: /^\/search\/issues\?q=is:pr is:merged author:alice/,
      body: {
        total_count: 3,
        incomplete_results: false,
        items: [
          {
            ...ghIssue("vercel/next.js", 10, {
              title: "Fix docs typo",
              html_url: "https://github.com/vercel/next.js/pull/10",
            }),
            pull_request: { url: "x", merged_at: "2026-11-01T00:00:00Z" },
          },
          {
            ...ghIssue("supabase/supabase-js", 3, {
              html_url: "https://github.com/supabase/supabase-js/pull/3",
            }),
            pull_request: { url: "x", merged_at: "2026-10-01T00:00:00Z" },
          },
          { ...ghIssue("alice/dotfiles", 1), pull_request: { url: "x", merged_at: "2026-09-01T00:00:00Z" } },
        ],
      },
    },
  ]);
});

describe("public profile /u/{login} (SPEC F6)", () => {
  it("is hidden until the user opts in", async () => {
    await signIn(env);
    await expect(env.c.services.profile.publicProfile(env.c.github("app"), "alice")).rejects.toMatchObject({
      status: 404,
    });
    await expect(env.c.services.profile.publicProfile(env.c.github("app"), "nobody")).rejects.toMatchObject({
      status: 404,
    });
  });

  it("lists merged PRs to other people's repos, with counts", async () => {
    const id = await signIn(env);
    await env.c.repos.users.updateProfile(id, { publicProfile: true });
    const p = await env.c.services.profile.publicProfile(env.c.github("app"), "ALICE");
    expect(p.mergedCount).toBe(2);
    expect(p.repos).toEqual(["vercel/next.js", "supabase/supabase-js"]);
    expect(p.prs[0]).toEqual({
      url: "https://github.com/vercel/next.js/pull/10",
      title: "Fix docs typo",
      repo: "vercel/next.js",
      mergedAt: "2026-11-01T00:00:00Z",
    });
  });
});

describe("repo stats resilience", () => {
  it("a failing repo becomes 'pending' instead of failing the whole page", async () => {
    env.gh.routes.unshift({ match: "/repos/boom/repo", status: 500, body: "x" });
    const stats = await env.c.services.repoStats.getOrCompute(env.c.github("t"), ["boom/repo"]);
    expect(stats.size).toBe(0);
  });

  it("DeepWiki check tolerates network errors", async () => {
    const svc = env.c.services.repoStats as unknown as { httpFetch: typeof fetch };
    svc.httpFetch = (async () => {
      throw new Error("offline");
    }) as typeof fetch;
    expect(await env.c.services.repoStats.deepwikiExists("o/r")).toBe(false);
  });
});
