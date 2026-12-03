import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { GET as cronDigest } from "@/app/api/cron/digest/route";
import { GET as cronRefresh } from "@/app/api/cron/refresh-stats/route";
import { GET as adminStats } from "@/app/api/admin/stats/route";
import { GET as unsubGet, POST as unsubPost } from "@/app/api/unsubscribe/route";
import { GET as getIssues } from "@/app/api/issues/route";
import { getContainer, setContainer } from "@/container";
import type { Db } from "@/lib/db/types";
import { encryptSecret } from "@/lib/crypto";
import { unsubscribeToken } from "@/services/watchlist";
import { buildTestContainer, req, signIn, TEST_KEY, type TestEnv } from "../helpers/container";
import { createTestDb, resetDb } from "../helpers/db";
import { ghIssue } from "../helpers/factories";
import { finderScenario } from "../helpers/scenario";

let db: Db;
let env: TestEnv;
beforeAll(async () => {
  db = await createTestDb();
});
afterAll(() => db.close());
beforeEach(async () => {
  await resetDb(db);
  env = buildTestContainer(db, finderScenario().routes);
});

const cron = (handler: typeof cronDigest, auth?: string) =>
  handler(req("/api/cron", { headers: auth ? { authorization: auth } : {} }));

describe("request timing", () => {
  it("logs method, path, status and duration for every API request, errors included", async () => {
    const info = vi.spyOn(env.c.logger, "info");
    await cron(cronDigest);
    expect(info).toHaveBeenCalledWith(
      "request",
      expect.objectContaining({
        method: "GET",
        path: "/api/cron",
        status: 401,
        durationMs: expect.any(Number),
        error: { code: "unauthorized", message: "Sign in required" },
      }),
    );
  });
});

describe("cron auth", () => {
  it("rejects missing or wrong secrets", async () => {
    expect((await cron(cronDigest)).status).toBe(401);
    expect((await cron(cronRefresh, "Bearer wrong")).status).toBe(401);
  });
  it("rejects everything when CRON_SECRET is unset", async () => {
    env = buildTestContainer(db, [], { CRON_SECRET: "" });
    expect((await cron(cronRefresh, "Bearer ")).status).toBe(401);
  });
});

describe("GET /api/cron/refresh-stats", () => {
  it("warms the search for the most common languages, then recomputes the most-viewed repos, with the app token", async () => {
    await signIn(env);
    await env.c.repos.impressions.record(
      env.auth.userId!,
      [
        "https://github.com/good/repo/issues/1",
        "https://github.com/good/repo/issues/4",
        "https://github.com/gone/repo/issues/1",
      ],
      "shown",
      env.clock.current,
    );
    env.tokens.length = 0;
    const res = await cron(cronRefresh, "Bearer cron-secret");
    expect(await res.json()).toEqual({
      refreshed: 1,
      failed: 1,
      remaining: 0,
      search: { warmed: 1, failed: 0 },
    });
    expect(env.tokens).toEqual(["app-token", "app-token"]);
    expect(
      env.gh.calls.filter((c) => c.includes("/search/issues")).map((c) => c.includes("TypeScript")),
    ).toEqual([true]);
    expect(await env.c.repos.repoStats.get("good/repo")).not.toBeNull();
  });

  it("stops when the time budget is used up", async () => {
    await signIn(env);
    await env.c.repos.impressions.record(
      env.auth.userId!,
      ["https://github.com/good/repo/issues/1", "https://github.com/dead/repo/issues/1"],
      "shown",
      env.clock.current,
    );
    let t = env.clock.current.getTime();
    env.c.clock.now = () => new Date((t += 200_000));
    expect(await env.c.services.statsRefresh.run({ budgetMs: 250_000 })).toEqual({
      refreshed: 1,
      failed: 0,
      remaining: 1,
    });
  });

  it("counts upstream exceptions as failures", async () => {
    await signIn(env);
    await env.c.repos.impressions.record(
      env.auth.userId!,
      ["https://github.com/boom/repo/issues/1"],
      "shown",
      env.clock.current,
    );
    env.gh.routes.unshift({ match: "/repos/boom/repo", status: 500, body: "down" });
    expect(await env.c.services.statsRefresh.run()).toEqual({ refreshed: 0, failed: 1, remaining: 0 });
  });
});

describe("GET /api/cron/digest (SPEC F7)", () => {
  async function subscriber(login: string, repos: string[]) {
    const id = await signIn(env, login);
    await env.c.repos.users.updateProfile(id, { digestOptIn: true, email: `${login}@example.com` });
    for (const r of repos) await env.c.repos.watchlist.add(id, r);
    return id;
  }

  it("emails new beginner issues that pass the hard filters, with one-click unsubscribe; once a week", async () => {
    const id = await subscriber("alice", ["good/repo", "dead/repo"]);
    env.gh.routes.unshift({
      match: /^\/search\/issues\?q=is:issue is:open no:assignee -linked:pr label:.* created:>=/,
      body: {
        total_count: 2,
        incomplete_results: false,
        items: [ghIssue("good/repo", 1, { title: "New <b>issue</b>" }), ghIssue("dead/repo", 1)],
      },
    });
    expect(await (await cron(cronDigest, "Bearer cron-secret")).json()).toEqual({
      sent: 1,
      skipped: 0,
      failed: 0,
    });
    const mail = env.sent[0]!;
    expect(mail.to).toBe("alice@example.com");
    expect(mail.subject).toBe("1 new beginner issue in repos you follow");
    expect(mail.html).toContain("New &lt;b&gt;issue&lt;/b&gt;");
    expect(mail.html).not.toContain("dead/repo");
    expect(mail.headers?.["List-Unsubscribe"]).toContain(`/api/unsubscribe?u=${id}&t=`);
    expect(await (await cron(cronDigest, "Bearer cron-secret")).json()).toEqual({
      sent: 0,
      skipped: 0,
      failed: 0,
    });
  });

  it("skips users with nothing new, and isolates failures per user", async () => {
    await subscriber("quiet", ["good/repo"]);
    env.gh.routes.unshift({
      match: /^\/search\/issues\?q=is:issue is:open no:assignee -linked:pr label:.* created:>=/,
      body: { total_count: 0, incomplete_results: false, items: [] },
    });
    expect(await env.c.services.digest.run()).toEqual({ sent: 0, skipped: 1, failed: 0 });
    await subscriber("broken", ["good/repo"]);
    env.gh.routes.unshift({
      match: /^\/search\/issues\?q=is:issue is:open no:assignee -linked:pr label:.* created:>=/,
      status: 500,
      body: "x",
    });
    expect((await env.c.services.digest.run()).failed).toBe(1);
  });
});

describe("unsubscribe", () => {
  it("unsubscribes with a valid signed link (GET or one-click POST) and rejects forged ones", async () => {
    const id = await signIn(env);
    await env.c.repos.users.updateProfile(id, { digestOptIn: true });
    const token = unsubscribeToken(id, "test-auth-secret-0123456789");
    expect((await unsubGet(req(`/api/unsubscribe?u=${id}&t=forged`))).status).toBe(400);
    expect((await unsubGet(req(`/api/unsubscribe?u=abc&t=${token}`))).status).toBe(400);
    expect(await (await env.c.repos.users.getById(id))!.digestOptIn).toBe(true);
    expect((await unsubPost(req(`/api/unsubscribe?u=${id}&t=${token}`, { method: "POST" }))).status).toBe(
      200,
    );
    expect((await env.c.repos.users.getById(id))!.digestOptIn).toBe(false);
    expect((await unsubGet(req(`/api/unsubscribe?u=${id}&t=${token}`))).status).toBe(200);
  });
});

describe("admin stats (RBAC)", () => {
  it("401 signed out, 403 for non-admins, funnel for admins", async () => {
    expect((await adminStats(req("/x"))).status).toBe(401);
    await signIn(env, "alice");
    expect((await adminStats(req("/x"))).status).toBe(403);
    await signIn(env, "admin");
    const body = await (await adminStats(req("/x"))).json();
    expect(body).toMatchObject({ signUps: 0, saved: 0 });
  });
  it("admin is tied to the GitHub id, so a re-registered old login gets 403", async () => {
    const adminId = await signIn(env, "admin");
    const admin = (await env.c.repos.users.getById(adminId))!;
    // The admin renames their GitHub account; the next sign-in refreshes the login.
    await env.c.repos.users.upsertFromGithub({
      githubId: admin.githubId,
      login: "admin-renamed",
      avatarUrl: null,
      email: null,
      accessTokenEnc: admin.accessTokenEnc!,
    });
    expect((await adminStats(req("/x"))).status).toBe(200);
    // Someone else registers the freed login "admin" with a different GitHub id.
    const { user: squatter } = await env.c.repos.users.upsertFromGithub({
      githubId: "999999",
      login: "admin",
      avatarUrl: null,
      email: null,
      accessTokenEnc: admin.accessTokenEnc!,
    });
    env.auth.userId = squatter.id;
    expect((await adminStats(req("/x"))).status).toBe(403);
  });
  it("401 when the session points at a deleted user", async () => {
    env.auth.userId = 4242;
    expect((await adminStats(req("/x"))).status).toBe(401);
    expect((await getIssues(req("/x"))).status).toBe(401);
  });
});

describe("token handling", () => {
  it("asks the user to sign in again when the stored token can't be decrypted", async () => {
    const id = await signIn(env);
    await db.query("update users set access_token_enc = $1 where id = $2", [
      encryptSecret("x", Buffer.alloc(32, 9).toString("base64")),
      id,
    ]);
    const res = await getIssues(req("/api/issues"));
    expect(res.status).toBe(401);
    expect((await res.json()).error.message).toContain("Sign in again");
    await db.query("update users set access_token_enc = null where id = $1", [id]);
    expect((await getIssues(req("/api/issues"))).status).toBe(401);
    expect(TEST_KEY).toBeTruthy();
  });

  it("returns 500 when the container can't be built", async () => {
    setContainer(undefined);
    const saved = process.env.DATABASE_URL;
    delete process.env.DATABASE_URL;
    const { resetConfigForTests } = await import("@/lib/config");
    resetConfigForTests();
    const res = await getIssues(req("/api/issues"));
    expect(res.status).toBe(500);
    if (saved) process.env.DATABASE_URL = saved;
  });

  it("builds the production container once for concurrent requests, and retries a failed build", async () => {
    const { resetConfigForTests } = await import("@/lib/config");
    const saved = process.env.DATABASE_URL;
    setContainer(undefined);
    try {
      delete process.env.DATABASE_URL;
      resetConfigForTests();
      await expect(getContainer()).rejects.toThrow("DATABASE_URL");
      process.env.DATABASE_URL = "postgres://u:p@localhost:5432/none"; // the pool connects lazily
      resetConfigForTests();
      const [a, b] = await Promise.all([getContainer(), getContainer()]);
      expect(a).toBe(b);
      await a.db.close();
    } finally {
      if (saved) process.env.DATABASE_URL = saved;
      else delete process.env.DATABASE_URL;
      resetConfigForTests();
      setContainer(env.c);
    }
  });
});
