import { describe, expect, it } from "vitest";
import { caseFromPr, closedIssueNumber, expectedFiles, searchCandidatePrs } from "@/eval/cases";
import {
  evaluateCase,
  evalMarkdownEntry,
  pacedLlm,
  pickBaseline,
  pickLlm,
  summarise,
  type CaseResult,
} from "@/eval/run";
import { GitHubClient } from "@/lib/github/client";
import type { BriefingLlm } from "@/lib/llm/types";
import { AppError } from "@/lib/errors";
import { fakeGitHub } from "../helpers/fakeGithub";
import { ghIssue } from "../helpers/factories";
import { defaultBriefing } from "../helpers/container";

describe("eval case selection", () => {
  it("reads the closing keyword", () => {
    expect(closedIssueNumber("This PR fixes #42 and more")).toBe(42);
    expect(closedIssueNumber("Closes: #7")).toBe(7);
    expect(closedIssueNumber("Related to #3")).toBeNull();
    expect(closedIssueNumber(null)).toBeNull();
  });

  it("keeps 1–5 changed non-test files and rejects PRs that add source files", () => {
    expect(
      expectedFiles([
        { filename: "src/a.ts", status: "modified" },
        { filename: "test/a.test.ts", status: "added" },
      ]),
    ).toEqual(["src/a.ts"]);
    expect(expectedFiles([{ filename: "tests/a.py", status: "modified" }])).toBeNull();
    expect(
      expectedFiles(Array.from({ length: 6 }, (_, i) => ({ filename: `src/${i}.ts`, status: "modified" }))),
    ).toBeNull();
    expect(
      expectedFiles([
        { filename: "src/a.ts", status: "modified" },
        { filename: "src/new.ts", status: "added" },
      ]),
    ).toBeNull();
  });

  const routes = [
    {
      match: "/repos/o/r/pulls/5",
      body: {
        number: 5,
        html_url: "https://github.com/o/r/pull/5",
        body: "Fixes #3",
        merged_at: "2026-06-01T00:00:00Z",
        base: { sha: "base123", repo: { full_name: "o/r" } },
      },
    },
    {
      match: "/repos/o/r/issues/3",
      body: ghIssue("o/r", 3, { body: "The parser crashes on empty input, see parse.ts for details." }),
    },
    { match: "/repos/o/r/pulls/5/files", body: [{ filename: "src/parse.ts", status: "modified" }] },
    {
      match: "/repos/o/r/pulls/6",
      body: {
        number: 6,
        html_url: "x",
        body: "no link",
        merged_at: "2026-06-01T00:00:00Z",
        base: { sha: "b" },
      },
    },
    {
      match: "/repos/o/r/pulls/7",
      body: { number: 7, html_url: "x", body: "Fixes #3", merged_at: null, base: { sha: "b" } },
    },
    {
      match: /^\/search\/issues/,
      body: {
        total_count: 1,
        incomplete_results: false,
        items: [{ ...ghIssue("o/r", 5), pull_request: { url: "x" } }],
      },
    },
  ];

  it("builds a case from a merged PR with its base SHA", async () => {
    const gh = new GitHubClient({ fetch: fakeGitHub(routes).fetch });
    expect(await caseFromPr(gh, "o/r", 5)).toEqual({
      issue_url: "https://github.com/o/r/issues/3",
      base_sha: "base123",
      expected_files: ["src/parse.ts"],
      pr_url: "https://github.com/o/r/pull/5",
    });
    expect(await caseFromPr(gh, "o/r", 6)).toBeNull();
    expect(await caseFromPr(gh, "o/r", 7)).toBeNull();
    expect(await caseFromPr(gh, "o/r", 8)).toBeNull();
    expect(await caseFromPr(gh, "o/r", 99)).toBeNull();
    expect(await searchCandidatePrs(gh, "Go", "2026-01-01..2026-02-01")).toEqual([
      { repo: "o/r", number: 5 },
    ]);
  });
});

describe("evaluateCase", () => {
  const gh = () =>
    new GitHubClient({
      token: "t",
      fetch: fakeGitHub([
        {
          match: "/repos/o/r/issues/3",
          body: ghIssue("o/r", 3, { title: "parse crash", body: "`parseInput` crashes in src/parse.ts" }),
        },
        {
          match: "/repos/o/r/git/trees/base123",
          body: {
            sha: "base123",
            truncated: false,
            tree: [
              { path: "src/parse.ts", type: "blob" },
              { path: "src/utils/format.ts", type: "blob" },
              { path: "README.md", type: "blob" },
            ],
          },
        },
        {
          match: /^\/search\/code/,
          body: {
            total_count: 1,
            incomplete_results: false,
            items: [
              { path: "src/parse.ts", repository: { full_name: "o/r" } },
              { path: "src/new-on-main.ts", repository: { full_name: "o/r" } },
            ],
          },
        },
        {
          match: "/repos/o/r/issues/3/comments",
          body: [
            {
              id: 1,
              user: { login: "a" },
              body: "fixed in https://github.com/o/r/pull/5",
              created_at: "x",
              author_association: "NONE",
            },
            { id: 2, user: { login: "b" }, body: "me too", created_at: "x", author_association: "NONE" },
          ],
        },
      ]).fetch,
    });
  const c = {
    issue_url: "https://github.com/o/r/issues/3",
    base_sha: "base123",
    expected_files: ["src/parse.ts"],
    pr_url: "https://github.com/o/r/pull/5",
  };

  it("baseline uses the tree at base_sha and ignores code-search hits that don't exist there", async () => {
    const r = await evaluateCase(gh(), c);
    expect(r.baseline[0]).toBe("src/parse.ts");
    expect(r.baseline).not.toContain("src/new-on-main.ts");
    expect(r.llm).toBeNull();
  });

  it("LLM mode validates paths, counts invented ones, and hides the fix PR from the prompt", async () => {
    let prompt: unknown;
    const llm: BriefingLlm = { model: "m", generate: async (input) => ((prompt = input), defaultBriefing) };
    const r = await evaluateCase(gh(), c, { llm });
    expect(r.llm).toEqual(["src/utils/format.ts"]);
    expect(r.modelInvented).toBe(1);
    expect(r.shownInvented).toBe(0);
    expect(JSON.stringify((prompt as { issue: unknown }).issue)).not.toContain("pull/5");
  });

  it("rejects bad URLs in the case file", async () => {
    await expect(evaluateCase(gh(), { ...c, issue_url: "nope" })).rejects.toThrow("Bad issue URL");
  });
});

describe("summaries", () => {
  const results: CaseResult[] = [
    {
      issueUrl: "a",
      expected: ["x"],
      baseline: ["x", "y"],
      llm: ["y", "z", "q", "x"],
      modelInvented: 2,
      shownInvented: 0,
    },
    { issueUrl: "b", expected: ["p", "q"], baseline: ["p"], llm: null, modelInvented: 0, shownInvented: 0 },
  ];
  it("computes hit@3 and recall@5 per mode", () => {
    expect(summarise(results, pickBaseline)).toEqual({ cases: 2, hitAt3: 1, recallAt5: 0.75, invented: 0 });
    expect(summarise(results, pickLlm)).toEqual({ cases: 1, hitAt3: 0, recallAt5: 1, invented: 0 });
  });
  it("renders the EVAL.md entry", () => {
    const md = evalMarkdownEntry("2026-12-02", "first run", summarise(results, pickBaseline), null, 0, null);
    expect(md).toContain("## 2026-12-02: first run");
    expect(md).toContain("not run (no LLM key set)");
    const md2 = evalMarkdownEntry(
      "d",
      "n",
      summarise(results, pickBaseline),
      summarise(results, pickLlm),
      2,
      4.25,
    );
    expect(md2).toContain("The model proposed 2 paths");
    expect(md2).toContain("4.25 / 5");
  });
});

describe("pacedLlm", () => {
  const input = {} as Parameters<BriefingLlm["generate"]>[0];
  const ok = { summary: "s" } as unknown as Awaited<ReturnType<BriefingLlm["generate"]>>;

  it("waits and retries rate-limited calls, then gives up after the budget", async () => {
    let n = 0;
    const slept: number[] = [];
    const flaky: BriefingLlm = {
      model: "m",
      generate: async () => {
        if (++n < 3) throw new AppError("rate_limited", "busy");
        return ok;
      },
    };
    const sleep = async (ms: number) => void slept.push(ms);
    const p = pacedLlm(flaky, { minGapMs: 0, waitMs: 60_000, retries: 5 }, sleep);
    expect(await p.generate(input)).toBe(ok);
    expect(n).toBe(3);
    expect(slept.filter((ms) => ms >= 60_000)).toEqual([60_000, 120_000]);

    const dead: BriefingLlm = {
      model: "m",
      generate: async () => Promise.reject(new AppError("rate_limited", "busy")),
    };
    await expect(
      pacedLlm(dead, { minGapMs: 0, waitMs: 1, retries: 1 }, sleep).generate(input),
    ).rejects.toThrow("busy");
  });

  it("does not retry other errors", async () => {
    let n = 0;
    const bad: BriefingLlm = {
      model: "m",
      generate: async () => {
        n++;
        throw new AppError("upstream_error", "declined");
      },
    };
    await expect(pacedLlm(bad, { minGapMs: 0, waitMs: 1, retries: 5 }).generate(input)).rejects.toThrow(
      "declined",
    );
    expect(n).toBe(1);
  });
});
