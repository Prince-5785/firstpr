import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { Db } from "@/lib/db/types";
import {
  BriefUsageRepo,
  CacheRepo,
  EventsRepo,
  FeedbackRepo,
  ImpressionsRepo,
  WatchlistRepo,
} from "@/repositories/misc";
import { RepoStatsRepo, type RepoStats } from "@/repositories/repoStats";
import { SavedIssuesRepo } from "@/repositories/savedIssues";
import { UsersRepo } from "@/repositories/users";
import { createTestDb, resetDb } from "../helpers/db";
import { NOW } from "../helpers/factories";

let db: Db;
let users: UsersRepo;

beforeAll(async () => {
  db = await createTestDb();
  users = new UsersRepo(db);
});
afterAll(() => db.close());
beforeEach(() => resetDb(db));

async function user(login = "alice") {
  return (
    await users.upsertFromGithub({
      githubId: `${login}-id`,
      login,
      avatarUrl: null,
      email: null,
      accessTokenEnc: "enc",
    })
  ).user;
}

describe("UsersRepo", () => {
  it("lets a new owner of a renamed login sign in before the old owner returns", async () => {
    const sign = (githubId: string, login: string) =>
      users.upsertFromGithub({ githubId, login, avatarUrl: null, email: null, accessTokenEnc: "t" });
    const bob = (await sign("1", "bob")).user;
    // bob renamed to "bobby" on GitHub and hasn't signed in since; someone else registered "bob".
    const newBob = await sign("2", "bob");
    expect(newBob.created).toBe(true);
    expect((await users.getByLogin("bob"))?.id).toBe(newBob.user.id);
    expect((await sign("1", "bobby")).user).toMatchObject({ id: bob.id, login: "bobby" });
  });

  it("creates on first sign-in and updates login/token later, keeping an existing email", async () => {
    const first = await users.upsertFromGithub({
      githubId: "1",
      login: "old",
      avatarUrl: "a",
      email: "me@x.io",
      accessTokenEnc: "t1",
    });
    expect(first.created).toBe(true);
    const second = await users.upsertFromGithub({
      githubId: "1",
      login: "new",
      avatarUrl: "b",
      email: null,
      accessTokenEnc: "t2",
    });
    expect(second.created).toBe(false);
    expect(second.user).toMatchObject({
      id: first.user.id,
      login: "new",
      accessTokenEnc: "t2",
      email: "me@x.io",
    });
    expect(await users.getByLogin("NEW")).not.toBeNull();
    expect((await users.getByGithubId("1"))?.login).toBe("new");
    expect(await users.getByGithubId("nope")).toBeNull();
    expect(await users.getById(999)).toBeNull();
    expect(await users.getByLogin("nobody")).toBeNull();
  });

  it("updates only the given profile fields and can clear email", async () => {
    const u = await user();
    const a = await users.updateProfile(u.id, { languages: ["Go"], email: "x@y.z" });
    expect(a).toMatchObject({
      languages: ["Go"],
      topics: [],
      difficulty: "any",
      publicProfile: false,
      email: "x@y.z",
    });
    const b = await users.updateProfile(u.id, { publicProfile: true, difficulty: "easy", email: null });
    expect(b).toMatchObject({ languages: ["Go"], publicProfile: true, difficulty: "easy", email: null });
    await expect(users.updateProfile(424242, {})).rejects.toThrow("not found");
  });

  it("rejects an invalid difficulty at the database level", async () => {
    const u = await user();
    await expect(users.updateProfile(u.id, { difficulty: "extreme" as never })).rejects.toThrow();
  });

  it("ranks the most common languages across users", async () => {
    const [a, b, c] = [await user("a"), await user("b"), await user("c")];
    await users.updateProfile(a.id, { languages: ["Go", "Rust"] });
    await users.updateProfile(b.id, { languages: ["Go", "Python"] });
    await users.updateProfile(c.id, { languages: ["Python", "Go"] });
    expect(await users.topLanguages(2)).toEqual(["Go", "Python"]);
  });

  it("lists digest recipients: opted in, has email and watchlist, not mailed in 6 days", async () => {
    const a = await user("a");
    const b = await user("b");
    const c = await user("c");
    for (const u of [a, b, c])
      await users.updateProfile(u.id, { digestOptIn: true, email: `${u.login}@x.io` });
    const wl = new WatchlistRepo(db);
    await wl.add(a.id, "o/r");
    await wl.add(b.id, "o/r");
    await users.markDigestSent(b.id, new Date(NOW.getTime() - 2 * 86_400_000));
    // An unconfirmed address never gets mail.
    expect(await users.listDigestRecipients(NOW)).toEqual([]);
    expect(await users.markEmailVerified(a.id, "other@x.io", NOW)).toBe(false);
    expect(await users.markEmailVerified(a.id, "A@X.io", NOW)).toBe(true);
    await users.markEmailVerified(b.id, "b@x.io", NOW);
    expect((await users.listDigestRecipients(NOW)).map((u) => u.login)).toEqual(["a"]);
    // Changing the address drops the confirmation.
    await users.updateProfile(a.id, { email: "a2@x.io" });
    expect(await users.listDigestRecipients(NOW)).toEqual([]);
    await users.markEmailVerified(a.id, "a2@x.io", NOW);
    await users.unsubscribe(a.id);
    expect(await users.listDigestRecipients(NOW)).toEqual([]);
  });
});

describe("SavedIssuesRepo", () => {
  it("saves once, revives archived issues, sets claimed_at, removes", async () => {
    const u = await user();
    const repo = new SavedIssuesRepo(db);
    const url = "https://github.com/o/r/issues/1";
    expect(await repo.save(u.id, url, "o/r", "T", NOW)).toBe(true);
    expect(await repo.save(u.id, url, "o/r", "T2", NOW)).toBe(false);
    const claimed = await repo.setStatus(u.id, url, "claimed", NOW);
    expect(claimed?.claimedAt?.toISOString()).toBe(NOW.toISOString());
    await repo.setStatus(u.id, url, "archived", NOW);
    await repo.save(u.id, url, "o/r", "T3", NOW);
    expect((await repo.get(u.id, url))?.status).toBe("saved");
    expect(await repo.setStatus(u.id, "https://github.com/o/r/issues/9", "claimed", NOW)).toBeNull();
    expect(await repo.list(u.id)).toHaveLength(1);
    expect(await repo.remove(u.id, url)).toBe(true);
    expect(await repo.remove(u.id, url)).toBe(false);
  });

  it("rejects unknown statuses", async () => {
    const u = await user();
    const repo = new SavedIssuesRepo(db);
    await repo.save(u.id, "https://github.com/o/r/issues/1", "o/r", "T", NOW);
    await expect(
      repo.setStatus(u.id, "https://github.com/o/r/issues/1", "bogus" as never, NOW),
    ).rejects.toThrow();
  });
});

describe("ImpressionsRepo + anti-swarm counts", () => {
  it("counts distinct savers inside the window", async () => {
    const [a, b, c] = [await user("a"), await user("b"), await user("c")];
    const imp = new ImpressionsRepo(db);
    const url = "https://github.com/o/r/issues/1";
    await imp.record(a.id, [url], "saved", NOW);
    await imp.record(a.id, [url], "saved", NOW);
    await imp.record(b.id, [url], "saved", NOW);
    await imp.record(c.id, [url], "saved", new Date(NOW.getTime() - 10 * 86_400_000));
    await imp.record(c.id, [url], "shown", NOW);
    await imp.record(c.id, [], "shown", NOW);
    const counts = await imp.recentSaves(
      [url, "https://github.com/o/r/issues/2"],
      new Date(NOW.getTime() - 7 * 86_400_000),
    );
    expect(counts.get(url)).toBe(2);
    expect(counts.has("https://github.com/o/r/issues/2")).toBe(false);
    expect(await imp.recentSaves([], NOW)).toEqual(new Map());
  });

  it("most-viewed repos for the cron refresh", async () => {
    const u = await user();
    const imp = new ImpressionsRepo(db);
    await imp.record(
      u.id,
      [
        "https://github.com/a/x/issues/1",
        "https://github.com/a/x/issues/2",
        "https://github.com/b/y/issues/1",
      ],
      "shown",
      NOW,
    );
    expect(await new RepoStatsRepo(db).mostViewed(10, new Date(NOW.getTime() - 86_400_000))).toEqual([
      "a/x",
      "b/y",
    ]);
  });
});

describe("WatchlistRepo", () => {
  it("caps at 10 repos atomically and treats re-adds as success", async () => {
    const u = await user();
    const wl = new WatchlistRepo(db);
    for (let i = 0; i < 10; i++) expect(await wl.add(u.id, `o/r${i}`)).toBe(true);
    expect(await wl.add(u.id, "o/r10")).toBe(false);
    expect(await wl.add(u.id, "o/r3")).toBe(true);
    await wl.remove(u.id, "O/R3");
    expect(await wl.list(u.id)).toHaveLength(9);
  });
});

describe("BriefUsageRepo", () => {
  it("enforces the daily limit under concurrency and refunds", async () => {
    const u = await user();
    const usage = new BriefUsageRepo(db);
    const results = await Promise.all(
      Array.from({ length: 15 }, () => usage.tryConsume(u.id, "2026-12-02", 10)),
    );
    expect(results.filter(Boolean)).toHaveLength(10);
    expect(await usage.used(u.id, "2026-12-02")).toBe(10);
    await usage.refund(u.id, "2026-12-02");
    expect(await usage.used(u.id, "2026-12-02")).toBe(9);
    expect(await usage.used(u.id, "2026-12-03")).toBe(0);
  });
});

describe("EventsRepo funnel", () => {
  it("counts distinct users per step, weekly actives and feedback", async () => {
    const [a, b] = [await user("a"), await user("b")];
    const ev = new EventsRepo(db);
    await ev.record(a.id, "sign_up", null, NOW);
    await ev.record(b.id, "sign_up", null, NOW);
    await ev.record(a.id, "saved", "u1", NOW);
    await ev.record(a.id, "saved", "u2", NOW);
    await ev.record(a.id, "claimed", "u1", NOW);
    await ev.record(a.id, "pr_opened", "u1", NOW);
    await ev.record(a.id, "merged", "u1", NOW);
    await ev.record(b.id, "briefed", "u1", new Date(NOW.getTime() - 30 * 86_400_000));
    await new ImpressionsRepo(db).record(b.id, ["u3"], "shown", NOW);
    const fb = new FeedbackRepo(db);
    await fb.put(a.id, "u1", true, NOW);
    await fb.put(a.id, "u1", false, NOW);
    await fb.put(b.id, "u1", true, NOW);
    expect(await ev.funnel(NOW)).toMatchObject({
      signUps: 2,
      saved: 1,
      claimed: 1,
      prOpened: 1,
      merged: 1,
      briefed: 1,
      weeklyActive: 2,
      issuesShown: 1,
      feedbackUp: 1,
      feedbackDown: 1,
    });
  });
});

describe("success metrics (SPEC §12)", () => {
  it("score vs merge, abandoned claims, max saves per issue", async () => {
    const [a, b, c] = [await user("a"), await user("b"), await user("c")];
    const saved = new SavedIssuesRepo(db);
    const old = new Date(NOW.getTime() - 20 * 86_400_000);
    await saved.save(a.id, "https://github.com/o/r/issues/1", "o/r", "t", NOW, 80);
    await saved.setStatus(
      a.id,
      "https://github.com/o/r/issues/1",
      "merged",
      NOW,
      "https://github.com/o/r/pull/9",
    );
    await saved.save(a.id, "https://github.com/o/r/issues/2", "o/r", "t", NOW, 40);
    await saved.setStatus(
      a.id,
      "https://github.com/o/r/issues/2",
      "closed",
      NOW,
      "https://github.com/o/r/pull/10",
    );
    await saved.save(b.id, "https://github.com/o/r/issues/3", "o/r", "t", NOW, 60);
    await saved.setStatus(b.id, "https://github.com/o/r/issues/3", "claimed", old);
    await saved.save(c.id, "https://github.com/o/r/issues/4", "o/r", "t", NOW, null);
    await saved.setStatus(c.id, "https://github.com/o/r/issues/4", "claimed", NOW);
    const imp = new ImpressionsRepo(db);
    for (const u of [a, b, c]) await imp.record(u.id, ["https://github.com/o/r/issues/3"], "saved", NOW);
    expect(await new EventsRepo(db).funnel(NOW)).toMatchObject({
      medianSavedScore: 60,
      medianScoreMerged: 80,
      medianScoreNotMerged: 40,
      savedWithPrMergeRate: 0.5,
      claimsAbandonedShare: 0.5,
      maxSavesPerIssueLast7d: 3,
    });
  });

  it("are empty before anyone saves anything", async () => {
    expect(await new EventsRepo(db).funnel(NOW)).toMatchObject({
      medianSavedScore: null,
      savedWithPrMergeRate: null,
      claimsAbandonedShare: null,
      maxSavesPerIssueLast7d: 0,
    });
  });
});

describe("CacheRepo", () => {
  it("search cache respects TTL and overwrites", async () => {
    const cache = new CacheRepo(db);
    await cache.putSearch("k", [1], NOW);
    expect((await cache.getSearch("k", 60_000, NOW))?.value).toEqual([1]);
    expect(await cache.getSearch("k", 60_000, new Date(NOW.getTime() + 120_000))).toBeNull();
    await cache.putSearch("k", [2], NOW);
    expect((await cache.getSearch("k", 60_000, NOW))?.value).toEqual([2]);
  });
  it("signals and briefings caches", async () => {
    const cache = new CacheRepo(db);
    await cache.putSignals("u", { a: 1 }, NOW);
    await cache.putSignals("u", { a: 2 }, NOW);
    expect((await cache.getSignals(["u", "v"], 60_000, NOW)).get("u")?.value).toEqual({ a: 2 });
    expect(await cache.getSignals([], 1, NOW)).toEqual(new Map());
    await cache.putBriefing("u", "2026-01-01T00:00:00Z", { s: 1 });
    await cache.putBriefing("u", "2026-01-01T00:00:00Z", { s: 2 });
    expect(await cache.getBriefing("u", "2026-01-01T00:00:00Z")).toEqual({ s: 2 });
    expect(await cache.getBriefing("u", "2026-01-02T00:00:00Z")).toBeNull();
  });
});

describe("RepoStatsRepo", () => {
  it("upserts and reads case-insensitively", async () => {
    const repo = new RepoStatsRepo(db);
    const s: RepoStats = {
      repo: "Owner/Repo",
      stars: 5,
      archived: false,
      defaultBranch: "main",
      sizeKb: 1,
      topics: ["cli"],
      language: "Go",
      newcomerMergeRate: 0.5,
      newcomerPrSample: 10,
      medianFirstResponseHours: 12.5,
      responseSample: 4,
      pushedAt: NOW,
      hasContributing: true,
      hasLicense: true,
      licenseSpdx: "MIT",
      hasCoc: false,
      prRestricted: false,
      prRestrictionReason: null,
      aiPolicy: null,
      assignmentRequired: true,
      hasDeepwiki: true,
      computedAt: NOW,
    };
    await repo.upsert(s);
    await repo.upsert({ ...s, stars: 6 });
    const got = await repo.get("owner/repo");
    expect(got).toMatchObject({
      stars: 6,
      topics: ["cli"],
      medianFirstResponseHours: 12.5,
      assignmentRequired: true,
    });
    expect(await repo.get("nope/nope")).toBeNull();
    expect(await repo.getMany([])).toEqual(new Map());
  });
});
