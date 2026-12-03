import { describe, expect, it } from "vitest";
import { estimateDifficulty, mentionedFiles } from "@/domain/difficulty";

const longBody = "x ".repeat(300);

describe("estimateDifficulty", () => {
  it("rates a docs typo issue as easy with reasons", () => {
    const r = estimateDifficulty({
      labels: ["documentation", "good first issue"],
      body: "Typo in README.md",
      comments: 0,
      repoSizeKb: 100,
    });
    expect(r.level).toBe("easy");
    expect(r.reasons).toEqual(
      expect.arrayContaining(['label "documentation"', "short description", "names exactly one file"]),
    );
  });

  it("rates a bug needing investigation with many comments as hard", () => {
    const r = estimateDifficulty({
      labels: ["bug", "needs-investigation"],
      body: longBody,
      comments: 14,
      repoSizeKb: 100,
    });
    expect(r.level).toBe("hard");
    expect(r.reasons).toContain("bug that needs investigation");
    expect(r.reasons).toContain("14 comments");
  });

  it("counts refactor/performance labels and multi-module bodies as harder", () => {
    const body = `${longBody} touches src/a/x.ts, lib/b/y.ts and pkg/c/z.go`;
    const r = estimateDifficulty({ labels: ["refactor"], body, comments: 0, repoSizeKb: 100 });
    expect(r.reasons).toContain("touches several modules");
    expect(r.level).toBe("hard");
  });

  it("treats very large repos as harder, preferring an exact file count", () => {
    expect(
      estimateDifficulty({ labels: [], body: longBody, comments: 0, repoSizeKb: 900_000 }).reasons,
    ).toContain("very large repo");
    expect(
      estimateDifficulty({ labels: [], body: longBody, comments: 0, repoSizeKb: 900_000, fileCount: 100 })
        .reasons,
    ).not.toContain("very large repo");
    expect(
      estimateDifficulty({ labels: [], body: longBody, comments: 0, repoSizeKb: 1, fileCount: 6000 }).reasons,
    ).toContain("very large repo");
  });

  it("defaults to medium with an explicit reason", () => {
    const r = estimateDifficulty({ labels: [], body: longBody, comments: 2, repoSizeKb: 100 });
    expect(r.level).toBe("medium");
    expect(r.reasons).toEqual(["no strong signals"]);
  });

  it("handles a missing body", () => {
    const r = estimateDifficulty({
      labels: [],
      body: undefined as unknown as string,
      comments: 0,
      repoSizeKb: 1,
    });
    expect(r.reasons).toContain("short description");
  });
});

describe("mentionedFiles", () => {
  it("finds paths and ignores versions and URLs", () => {
    expect(mentionedFiles("See `src/index.ts` and lib/x.js, not v1.2.3 or https://a.com/b.html")).toEqual([
      "src/index.ts",
      "lib/x.js",
    ]);
  });
});
