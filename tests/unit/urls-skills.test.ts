import { describe, expect, it } from "vitest";
import { isRepoFullName, issueUrl, parseIssueUrl, repoFromApiUrl, repoFromIssueUrl } from "@/domain/urls";
import {
  detectLanguages,
  detectTopics,
  normaliseLanguages,
  normaliseTopics,
  topCounts,
} from "@/domain/skills";

describe("parseIssueUrl (SPEC §9 validator)", () => {
  it("accepts a canonical issue URL", () => {
    expect(parseIssueUrl("https://github.com/vercel/next.js/issues/123")).toEqual({
      owner: "vercel",
      repo: "next.js",
      number: 123,
      fullName: "vercel/next.js",
      url: "https://github.com/vercel/next.js/issues/123",
    });
  });
  it("trims whitespace", () => {
    expect(parseIssueUrl("  https://github.com/a/b/issues/1 ")?.number).toBe(1);
  });
  it.each([
    "http://github.com/a/b/issues/1",
    "https://github.com/a/b/pull/1",
    "https://github.com/a/b/issues/0",
    "https://github.com/a/b/issues/1?x=1",
    "https://github.com/a/b/issues/1#c",
    "https://evil.com/a/b/issues/1",
    "https://github.com.evil.com/a/b/issues/1",
    "https://github.com/a/../issues/1",
    "https://github.com/-a/b/issues/1",
    "https://github.com/a/b/issues/12345678901",
    "javascript:alert(1)",
    "",
  ])("rejects %j", (u) => expect(parseIssueUrl(u)).toBeNull());

  it("helpers", () => {
    expect(issueUrl("o/r", 5)).toBe("https://github.com/o/r/issues/5");
    expect(repoFromApiUrl("https://api.github.com/repos/o/r")).toBe("o/r");
    expect(repoFromIssueUrl("https://github.com/o/r/issues/5")).toBe("o/r");
    expect(repoFromIssueUrl("https://github.com/o/r/pull/5")).toBe("o/r");
    expect(isRepoFullName("o/r.js")).toBe(true);
    expect(isRepoFullName("o/..")).toBe(false);
    expect(isRepoFullName("o")).toBe(false);
    expect(isRepoFullName("o/r/x")).toBe(false);
  });
});

describe("skills detection (SPEC F1)", () => {
  it("top 5 languages, ignoring forks and nulls", () => {
    const repos = [
      ...Array(4).fill({ language: "TypeScript" }),
      ...Array(3).fill({ language: "Go" }),
      { language: "Rust" },
      { language: "C" },
      { language: "Zig" },
      { language: "Lua" },
      { language: null },
      ...Array(9).fill({ language: "Java", fork: true }),
    ];
    expect(detectLanguages(repos)).toEqual(["TypeScript", "Go", "C", "Lua", "Rust"]);
  });
  it("top 10 starred topics", () => {
    const starred = [
      { topics: ["react", "cli"] },
      { topics: ["react"] },
      {},
      { topics: Array.from({ length: 12 }, (_, i) => `t${i}`) },
    ];
    const t = detectTopics(starred);
    expect(t[0]).toBe("react");
    expect(t).toHaveLength(10);
  });
  it("topCounts breaks ties alphabetically", () => {
    expect(topCounts(["b", "a"], 2)).toEqual(["a", "b"]);
  });
  it("normalises user input", () => {
    expect(normaliseTopics([" Machine Learning ", "cli", "cli", "bad topic!", ""])).toEqual([
      "machine-learning",
      "cli",
    ]);
    expect(normaliseLanguages(["typescript", "c#", "  Go", "<script>"])).toEqual(["TypeScript", "C#", "Go"]);
  });
});
