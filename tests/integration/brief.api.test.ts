import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { POST as postBrief } from "@/app/api/brief/route";
import { POST as postFeedback } from "@/app/api/brief/feedback/route";
import type { Db } from "@/lib/db/types";
import { AppError } from "@/lib/errors";
import type { FakeRoute } from "../helpers/fakeGithub";
import { buildTestContainer, req, signIn, type TestEnv } from "../helpers/container";
import { createTestDb, resetDb } from "../helpers/db";
import { ghIssue, ghPull } from "../helpers/factories";
import { issueRoute, repoRoutes, timelineRoute } from "../helpers/scenario";

const ISSUE_URL = "https://github.com/good/repo/issues/1";

function briefRoutes(): FakeRoute[] {
  return [
    issueRoute(
      ghIssue("good/repo", 1, { body: "The month is wrong in `formatDate` (src/utils/format.ts)." }),
    ),
    timelineRoute("good/repo", 1, []),
    ...repoRoutes("good/repo"),
    {
      match: "/repos/good/repo/git/trees/main",
      body: {
        sha: "t",
        truncated: false,
        tree: ["src/utils/format.ts", "src/index.ts", "README.md", "CONTRIBUTING.md", "test/format.test.ts"]
          .map((path) => ({ path, type: "blob" }))
          .concat([{ path: "src", type: "tree" }]),
      },
    },
    {
      match: /^\/search\/code/,
      body: {
        total_count: 2,
        incomplete_results: false,
        items: [
          { path: "src/utils/format.ts", repository: { full_name: "good/repo" } },
          { path: "src/deleted.ts", repository: { full_name: "good/repo" } },
        ],
      },
    },
    {
      match: "/repos/good/repo/contents/src/utils/format.ts",
      body: Array.from({ length: 300 }, (_, i) => `line ${i}`).join("\n"),
      headers: { "content-type": "text/plain" },
    },
    {
      match: "/repos/good/repo/issues/1/comments",
      body: [
        {
          id: 1,
          user: { login: "x", id: 1 },
          body: "Repro: run formatDate(new Date())",
          created_at: "2026-11-30T00:00:00Z",
          author_association: "NONE",
        },
      ],
    },
    {
      match: "/repos/good/repo/commits",
      body: [
        { sha: "abc", commit: { message: "fix" } },
        { sha: "def", commit: { message: "feat" } },
      ],
    },
    {
      match: "/repos/good/repo/commits/abc/pulls",
      body: [ghPull(10, { html_url: "https://github.com/good/repo/pull/10", title: "Fix month" })],
    },
    { match: "/repos/good/repo/commits/def/pulls", body: [ghPull(11, { merged_at: null })] },
  ];
}

let db: Db;
let env: TestEnv;
beforeAll(async () => {
  db = await createTestDb();
});
afterAll(() => db.close());
beforeEach(async () => {
  await resetDb(db);
  env = buildTestContainer(db, briefRoutes());
});

const brief = (url = ISSUE_URL) => postBrief(req("/api/brief", { method: "POST", body: { url } }));

describe("POST /api/brief (SPEC F5)", () => {
  it("requires sign-in", async () => {
    expect((await brief()).status).toBe(401);
  });

  it("validates the URL strictly before fetching anything", async () => {
    await signIn(env);
    for (const url of ["https://evil.com/a/b/issues/1", "https://github.com/a/b/pull/1", "not a url"]) {
      const res = await brief(url);
      expect(res.status).toBe(400);
    }
    expect(env.gh.calls).toEqual([]);
  });

  it("requires a JSON content type (CSRF guard) and valid JSON", async () => {
    await signIn(env);
    const form = await postBrief(
      req("/api/brief", {
        method: "POST",
        body: `url=${ISSUE_URL}`,
        headers: { "content-type": "application/x-www-form-urlencoded" },
      }),
    );
    expect(form.status).toBe(400);
    const broken = await postBrief(req("/api/brief", { method: "POST", body: "{nope" }));
    expect((await broken.json()).error.message).toBe("Body is not valid JSON");
  });

  it("builds a grounded briefing: only real paths, similar merged PRs, rules box, DeepWiki link", async () => {
    await signIn(env);
    await env.c.services.repoStats.compute(env.c.github("t"), "good/repo");
    const res = await brief();
    expect(res.status).toBe(200);
    const { briefing, cached, status, remainingToday } = await res.json();
    expect(cached).toBe(false);
    expect(status.available).toBe(true);
    expect(remainingToday).toBe(9);
    expect(briefing.likely_files.map((f: { path: string }) => f.path)).toEqual(["src/utils/format.ts"]);
    expect(briefing.dropped_paths).toEqual(["src/invented/ghost.ts"]);
    expect(briefing.files_confident).toBe(true);
    expect(briefing.plan.join("\n")).not.toContain("```");
    expect(briefing.similar_prs).toEqual([
      {
        url: "https://github.com/good/repo/pull/10",
        title: "Fix month",
        mergedAt: expect.any(String),
        file: "src/utils/format.ts",
      },
    ]);
    expect(briefing.rules).toMatchObject({ assignmentRequired: true, testCommand: "npm test" });
    expect(briefing.deepwiki_url).toBe("https://deepwiki.com/good/repo");
    expect(briefing.model).toBe("test-model");
    // The issue is read once: the live status check reuses it.
    expect(env.gh.calls.filter((c) => c === "GET /repos/good/repo/issues/1")).toHaveLength(1);
    // CONTRIBUTING comes from the tree: one read at the briefed ref, no probing of other paths.
    expect(env.gh.calls.filter((c) => /contributing.*\?ref=/i.test(c))).toEqual([
      "GET /repos/good/repo/contents/CONTRIBUTING.md?ref=main",
    ]);
  });

  it("sends the LLM only tree paths, capped snippets, and code-search hits that exist in the tree", async () => {
    await signIn(env);
    await brief();
    const input = env.llmCalls[0] as {
      treePaths: string[];
      candidates: { path: string; snippet: string | null }[];
      issue: { comments: unknown[] };
    };
    expect(input.treePaths).not.toContain("src");
    expect(input.candidates[0]?.path).toBe("src/utils/format.ts");
    expect(input.candidates.map((c) => c.path)).not.toContain("src/deleted.ts");
    expect(input.candidates[0]?.snippet?.split("\n")).toHaveLength(150);
    expect(input.issue.comments).toHaveLength(1);
  });

  it("says 'not confident' when no suggested path exists", async () => {
    await signIn(env);
    env.llmOutput.value = {
      ...(env.llmOutput.value as object),
      likely_files: [{ path: "nope.ts", why: "?" }],
    } as never;
    const { briefing } = await (await brief()).json();
    expect(briefing.files_confident).toBe(false);
    expect(briefing.likely_files).toEqual([]);
    expect(briefing.similar_prs).toEqual([]);
  });

  it("caches by (issue_url, updated_at): second call costs no quota and no LLM call", async () => {
    await signIn(env);
    await brief();
    const res = await (await brief()).json();
    expect(res.cached).toBe(true);
    expect(res.remainingToday).toBe(9);
    expect(env.llmCalls).toHaveLength(1);
  });

  it("regenerates when the issue was updated", async () => {
    await signIn(env);
    await brief();
    env.gh.routes.unshift(issueRoute(ghIssue("good/repo", 1, { updated_at: "2026-12-02T11:00:00Z" })));
    expect((await (await brief()).json()).cached).toBe(false);
    expect(env.llmCalls).toHaveLength(2);
  });

  it("enforces 10 briefings per user per day", async () => {
    const id = await signIn(env);
    for (let i = 0; i < 10; i++) await env.c.repos.usage.tryConsume(id, "2026-12-02", 10);
    const res = await brief();
    expect(res.status).toBe(429);
    expect((await res.json()).error.message).toContain("10 briefings");
    env.clock.current = new Date("2026-12-03T00:00:01Z");
    expect((await brief()).status).toBe(200);
  });

  it("refunds the quota when generation fails and maps LLM errors", async () => {
    const id = await signIn(env);
    env.llmOutput.value = new AppError("upstream_error", "The AI declined to brief this issue");
    const res = await brief();
    expect(res.status).toBe(502);
    expect(await env.c.repos.usage.used(id, "2026-12-02")).toBe(0);
  });

  it("returns 500 without leaking details on unexpected errors", async () => {
    await signIn(env);
    env.llmOutput.value = new Error("secret internal detail");
    const res = await brief();
    expect(res.status).toBe(500);
    expect(JSON.stringify(await res.json())).not.toContain("secret");
  });

  it("404 for a missing issue, 400 for a pull request URL disguised as an issue", async () => {
    await signIn(env);
    expect((await brief("https://github.com/good/repo/issues/404")).status).toBe(404);
    env.gh.routes.unshift(issueRoute(ghIssue("good/repo", 7, { pull_request: { url: "x" } })));
    expect((await brief("https://github.com/good/repo/issues/7")).status).toBe(400);
  });

  it("reports a taken issue in the briefing response", async () => {
    await signIn(env);
    env.gh.routes.unshift(
      issueRoute(
        ghIssue("good/repo", 1, {
          body: "x",
          assignee: { login: "z", id: 1 },
          assignees: [{ login: "z", id: 1 }],
        }),
      ),
    );
    expect((await (await brief()).json()).status.reason).toBe("assigned");
  });

  it("records a 'briefed' funnel event", async () => {
    await signIn(env);
    await brief();
    expect((await env.c.services.admin.funnel()).briefed).toBe(1);
  });
});

describe("POST /api/brief/feedback", () => {
  it("stores 👍/👎 per user and issue", async () => {
    await signIn(env);
    const ok = await postFeedback(
      req("/x", { method: "POST", body: { issueUrl: ISSUE_URL, helpful: false } }),
    );
    expect(ok.status).toBe(200);
    expect((await env.c.services.admin.funnel()).feedbackDown).toBe(1);
    expect(
      (await postFeedback(req("/x", { method: "POST", body: { issueUrl: "bad", helpful: true } }))).status,
    ).toBe(400);
    expect((await postFeedback(req("/x", { method: "POST", body: { issueUrl: ISSUE_URL } }))).status).toBe(
      400,
    );
  });
});
