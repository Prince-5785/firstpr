import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { GET as getPrs } from "@/app/api/me/prs/route";
import {
  DELETE as delSaved,
  GET as listSaved,
  PATCH as patchSaved,
  POST as postSaved,
} from "@/app/api/me/saved/route";
import { GET as getProfile, PATCH as patchProfile } from "@/app/api/me/profile/route";
import { DELETE as delWatch, GET as getWatch, POST as postWatch } from "@/app/api/me/watchlist/route";
import { GET as verifyGet, POST as verifyPost } from "@/app/api/verify-email/route";
import { EMAIL_LINK_TTL_MS } from "@/services/profile";
import type { Db } from "@/lib/db/types";
import type { GhIssue } from "@/lib/github/types";
import { buildTestContainer, req, signIn, type TestEnv } from "../helpers/container";
import { createTestDb, resetDb } from "../helpers/db";
import { daysAgo, ghIssue, ghRepo } from "../helpers/factories";
import { finderScenario } from "../helpers/scenario";

const URL1 = "https://github.com/good/repo/issues/1";

function prItem(n: number, over: Partial<GhIssue>): GhIssue {
  return ghIssue("good/repo", n, {
    html_url: `https://github.com/good/repo/pull/${n}`,
    pull_request: { url: "x", merged_at: null },
    ...over,
  });
}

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

const save = (issueUrl: string) => postSaved(req("/api/me/saved", { method: "POST", body: { issueUrl } }));
const patch = (issueUrl: string, status: string) =>
  patchSaved(req("/api/me/saved", { method: "PATCH", body: { issueUrl, status } }));

describe("saved issues (SPEC F6)", () => {
  it("requires sign-in on every method", async () => {
    expect((await listSaved(req("/x"))).status).toBe(401);
    expect((await save(URL1)).status).toBe(401);
    expect((await patch(URL1, "claimed")).status).toBe(401);
  });

  it("save re-checks live: an available issue is saved, a taken one is refused with 409", async () => {
    await signIn(env);
    const ok = await save(URL1);
    expect(ok.status).toBe(201);
    expect((await ok.json()).saved).toBe(true);
    const taken = await save("https://github.com/good/repo/issues/2");
    expect(taken.status).toBe(409);
    expect((await taken.json()).status.reason).toBe("assigned");
    const list = await (await listSaved(req("/x"))).json();
    expect(list.saved.map((s: { issueUrl: string }) => s.issueUrl)).toEqual([URL1]);
  });

  it("stores the issue's score at save time when repo stats are cached", async () => {
    await signIn(env);
    await save("https://github.com/good/repo/issues/4");
    expect(
      (await env.c.repos.saved.get(env.auth.userId!, "https://github.com/good/repo/issues/4"))?.score,
    ).toBeNull();
    await env.c.services.repoStats.compute(env.c.github("t"), "good/repo");
    await save(URL1);
    const score = (await env.c.repos.saved.get(env.auth.userId!, URL1))?.score;
    expect(score).toBeGreaterThan(50);
  });

  it("walks the states: saved → claimed → archived, and records funnel events once", async () => {
    await signIn(env);
    await save(URL1);
    await save(URL1);
    expect((await (await patch(URL1, "claimed")).json()).saved.status).toBe("claimed");
    await patch(URL1, "claimed");
    expect((await (await patch(URL1, "archived")).json()).saved.status).toBe("archived");
    const f = await env.c.services.admin.funnel();
    expect([f.saved, f.claimed]).toEqual([1, 1]);
    const [{ n }] = (await db.query<{ n: number }>(
      "select count(*)::int as n from events where kind in ('saved','claimed')",
    )) as [{ n: number }];
    expect(n).toBe(2);
  });

  it("rejects statuses the user can't set and unknown issues", async () => {
    await signIn(env);
    await save(URL1);
    expect((await patch(URL1, "merged")).status).toBe(400);
    expect((await patch("https://github.com/good/repo/issues/9", "claimed")).status).toBe(404);
    expect((await patch("nope", "claimed")).status).toBe(400);
  });

  it("deletes a saved issue", async () => {
    await signIn(env);
    await save(URL1);
    expect((await delSaved(req("/x", { method: "DELETE", body: { issueUrl: URL1 } }))).status).toBe(204);
    expect((await delSaved(req("/x", { method: "DELETE", body: { issueUrl: URL1 } }))).status).toBe(404);
    expect((await delSaved(req("/x", { method: "DELETE", body: { issueUrl: "x" } }))).status).toBe(400);
  });

  it("users can't touch each other's saved issues", async () => {
    await signIn(env, "alice");
    await save(URL1);
    await signIn(env, "mallory");
    expect((await patch(URL1, "archived")).status).toBe(404);
    expect((await (await listSaved(req("/x"))).json()).saved).toEqual([]);
  });
});

describe("GET /api/me/prs (tracker)", () => {
  function prRoutes(items: GhIssue[]) {
    env.gh.routes.unshift(
      {
        match: /^\/search\/issues\?q=is:pr author:alice/,
        body: { total_count: items.length, incomplete_results: false, items },
      },
      {
        match: "/repos/good/repo/pulls/11/reviews",
        body: [
          {
            id: 1,
            user: { login: "m", id: 1 },
            state: "CHANGES_REQUESTED",
            author_association: "MEMBER",
            html_url: "https://github.com/good/repo/pull/11#review-1",
          },
        ],
      },
      { match: "/repos/good/repo/pulls/10/reviews", body: [] },
    );
  }

  it("groups PRs and links the changes-requested review", async () => {
    await signIn(env);
    prRoutes([
      prItem(10, { state: "open" }),
      prItem(11, { state: "open" }),
      prItem(12, { state: "closed", pull_request: { url: "x", merged_at: daysAgo(1) } }),
      prItem(13, { state: "closed" }),
    ]);
    const d = await (await getPrs(req("/x"))).json();
    expect(d.prs.waiting.map((p: { number: number }) => p.number)).toEqual([10]);
    expect(d.prs.changes_requested[0].reviewUrl).toBe("https://github.com/good/repo/pull/11#review-1");
    expect(d.prs.merged).toHaveLength(1);
    expect(d.prs.closed).toHaveLength(1);
  });

  it("auto-detects PR opened then merged for a saved issue, recording funnel events", async () => {
    await signIn(env);
    await save(URL1);
    await patch(URL1, "claimed");
    prRoutes([prItem(10, { state: "open", body: "Fixes #1" })]);
    let d = await (await getPrs(req("/x"))).json();
    expect(d.saved[0]).toMatchObject({ status: "pr_open", prUrl: "https://github.com/good/repo/pull/10" });
    env.gh.routes.unshift({
      match: /^\/search\/issues\?q=is:pr author:alice/,
      body: {
        total_count: 1,
        incomplete_results: false,
        items: [
          prItem(10, {
            state: "closed",
            body: "Fixes #1",
            pull_request: { url: "x", merged_at: daysAgo(0) },
          }),
        ],
      },
    });
    d = await (await getPrs(req("/x"))).json();
    expect(d.saved[0].status).toBe("merged");
    const f = await env.c.services.admin.funnel();
    expect([f.prOpened, f.merged]).toEqual([1, 1]);
  });

  it("a saved issue whose PR was closed unmerged becomes closed; unrelated PRs change nothing", async () => {
    await signIn(env);
    await save(URL1);
    prRoutes([
      prItem(13, { state: "closed", body: "Fixes #1" }),
      prItem(14, { state: "closed", body: "Fixes #100" }),
    ]);
    const d = await (await getPrs(req("/x"))).json();
    expect(d.saved[0].status).toBe("closed");
  });

  it("shows a claim reminder after 7 days without a PR", async () => {
    await signIn(env);
    await save(URL1);
    await patch(URL1, "claimed");
    prRoutes([]);
    expect((await (await getPrs(req("/x"))).json()).saved[0].claimReminder).toBe(false);
    env.clock.current = new Date(env.clock.current.getTime() + 8 * 86_400_000);
    expect((await (await getPrs(req("/x"))).json()).saved[0].claimReminder).toBe(true);
  });
});

describe("profile (SPEC F1)", () => {
  it("detects top languages from repos and topics from stars", async () => {
    await signIn(env);
    env.gh.routes.unshift(
      {
        match: "/users/alice/repos",
        body: [
          { language: "Go" },
          { language: "Go" },
          { language: "Rust" },
          { language: "Python", fork: true },
        ],
      },
      {
        match: "/users/alice/starred",
        body: [ghRepo("a/b", { topics: ["cli", "react"] }), ghRepo("c/d", { topics: ["cli"] })],
      },
    );
    const body = await (await getProfile(req("/api/me/profile?detect=1"))).json();
    expect(body.detected).toEqual({ languages: ["Go", "Rust"], topics: ["cli", "react"] });
    expect(body.profile).not.toHaveProperty("accessTokenEnc");
    expect((await (await getProfile(req("/api/me/profile"))).json()).detected).toBeNull();
  });

  it("updates and normalises the profile; rejects unknown fields and bad emails", async () => {
    await signIn(env);
    const res = await patchProfile(
      req("/x", {
        method: "PATCH",
        body: {
          languages: ["typescript", "go"],
          topics: ["Machine Learning"],
          difficulty: "easy",
          publicProfile: true,
          email: "a@b.co",
        },
      }),
    );
    expect((await res.json()).profile).toMatchObject({
      languages: ["TypeScript", "Go"],
      topics: ["machine-learning"],
      difficulty: "easy",
      publicProfile: true,
      email: "a@b.co",
    });
    expect((await patchProfile(req("/x", { method: "PATCH", body: { accessTokenEnc: "x" } }))).status).toBe(
      400,
    );
    expect((await patchProfile(req("/x", { method: "PATCH", body: { email: "not-an-email" } }))).status).toBe(
      400,
    );
    expect((await patchProfile(req("/x", { method: "PATCH", body: { difficulty: "extreme" } }))).status).toBe(
      400,
    );
  });
});

describe("digest email confirmation", () => {
  const setEmail = async (email: string) =>
    (await patchProfile(req("/x", { method: "PATCH", body: { email } }))).json();
  const linkIn = (html: string) => {
    const m = /href="([^"]*\/api\/verify-email\?[^"]*)"/.exec(html);
    if (!m) throw new Error("no confirmation link in email");
    return m[1]!.replaceAll("&amp;", "&");
  };
  const follow = async (url: string) => {
    const res = await verifyGet(req(url.replace("https://firstpr.test", "")));
    expect(res.status).toBe(303);
    return res.headers.get("location");
  };

  it("the GitHub sign-in email counts as confirmed", async () => {
    await signIn(env);
    expect((await (await getProfile(req("/api/me/profile"))).json()).profile.emailVerified).toBe(true);
  });

  it("a typed-in address gets a link; following it confirms only that address", async () => {
    await signIn(env);
    const body = await setEmail("new@b.co");
    expect(body).toMatchObject({
      confirmationSent: true,
      profile: { email: "new@b.co", emailVerified: false },
    });
    expect(env.sent).toHaveLength(1);
    expect(env.sent[0]!.to).toBe("new@b.co");
    const link = linkIn(env.sent[0]!.html);

    // Tampered token, then a link for an address that is no longer current.
    expect(await follow(link.replace(/t=[^&]+/, "t=bad"))).toBe(
      "https://firstpr.test/watchlist?email=invalid",
    );
    await setEmail("other@b.co");
    expect(await follow(link)).toBe("https://firstpr.test/watchlist?email=invalid");
    expect((await (await getProfile(req("/api/me/profile"))).json()).profile.emailVerified).toBe(false);

    const good = linkIn(env.sent[1]!.html);
    expect(await follow(good)).toBe("https://firstpr.test/watchlist?email=confirmed");
    expect((await (await getProfile(req("/api/me/profile"))).json()).profile.emailVerified).toBe(true);
    // Saving the same address again keeps it confirmed and sends nothing.
    expect((await setEmail("OTHER@b.co")).confirmationSent).toBe(false);
    expect(env.sent).toHaveLength(2);
  });

  it("expired links are refused", async () => {
    await signIn(env);
    await setEmail("new@b.co");
    env.clock.current = new Date(env.clock.current.getTime() + EMAIL_LINK_TTL_MS + 1000);
    expect(await follow(linkIn(env.sent[0]!.html))).toBe("https://firstpr.test/watchlist?email=invalid");
  });

  it("resend: needs sign-in and an unconfirmed address", async () => {
    const resend = () => verifyPost(req("/x", { method: "POST", body: {} }));
    expect((await resend()).status).toBe(401);
    await signIn(env);
    expect((await resend()).status).toBe(400); // already confirmed
    await setEmail("new@b.co");
    expect(await (await resend()).json()).toEqual({ sent: true });
    expect(env.sent).toHaveLength(2);
    await patchProfile(req("/x", { method: "PATCH", body: { email: null } }));
    expect((await resend()).status).toBe(400);
  });
});

describe("watchlist (SPEC F7)", () => {
  it("adds existing repos (URL or owner/repo), enforces 10, removes", async () => {
    await signIn(env);
    const add = (repo: string) => postWatch(req("/x", { method: "POST", body: { repo } }));
    expect((await (await add("https://github.com/good/repo")).json()).repos).toEqual(["good/repo"]);
    expect((await add("no/such")).status).toBe(404);
    expect((await add("bad name!")).status).toBe(400);
    for (let i = 0; i < 9; i++) await env.c.repos.watchlist.add(env.auth.userId!, `x/r${i}`);
    const over = await add("dead/repo");
    expect(over.status).toBe(400);
    expect((await over.json()).error.message).toContain("up to 10");
    expect(
      (await (await delWatch(req("/x", { method: "DELETE", body: { repo: "good/repo" } }))).json()).repos,
    ).toHaveLength(9);
    expect((await (await getWatch(req("/x"))).json()).repos).toHaveLength(9);
  });
});
