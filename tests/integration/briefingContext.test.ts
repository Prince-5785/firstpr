import { describe, expect, it } from "vitest";
import { GitHubClient } from "@/lib/github/client";
import { buildBriefingContext } from "@/services/briefingContext";
import { fakeGitHub } from "../helpers/fakeGithub";

const tree = ["src/vaults.py", "src/codec.py", "src/unrelated.py", "docs/big.md"].map((path) => ({
  path,
  type: "blob",
}));
const many = Array.from({ length: 25 }, (_, i) => ({ filename: `src/f${i}.py` }));

describe("buildBriefingContext co-change candidates", () => {
  it("adds files changed with the top file in past commits at `ref`, skipping huge commits", async () => {
    const fake = fakeGitHub([
      { match: /\/git\/trees\/base1/, body: { tree } },
      {
        match: "/repos/o/r/commits?sha=base1&path=src/vaults.py",
        body: [{ sha: "c1" }, { sha: "c2" }, { sha: "big" }],
      },
      {
        match: "/repos/o/r/commits/c1",
        body: {
          sha: "c1",
          files: [{ filename: "src/vaults.py" }, { filename: "src/codec.py" }, { filename: "gone.py" }],
        },
      },
      { match: "/repos/o/r/commits/c2", body: { sha: "c2", files: [{ filename: "src/codec.py" }] } },
      {
        match: "/repos/o/r/commits/big",
        body: { sha: "big", files: [{ filename: "src/unrelated.py" }, ...many] },
      },
    ]);
    const gh = new GitHubClient({ token: undefined, fetch: fake.fetch });
    const ctx = await buildBriefingContext(
      gh,
      "o/r",
      { title: "Null metadata in vaults.py", body: "" },
      { ref: "base1" },
    );
    const paths = ctx.candidates.map((c) => c.path);
    expect(paths[0]).toBe("src/vaults.py");
    expect(paths[1]).toBe("src/codec.py");
    expect(ctx.candidates[1]?.reasons).toEqual(["changed together with src/vaults.py"]);
    expect(paths).not.toContain("src/unrelated.py");
    expect(paths).not.toContain("gone.py");
    expect(fake.calls.some((c) => c.includes("commits?sha=base1&path=src/vaults.py"))).toBe(true);
  });

  it("falls back to the most-changed files when nothing in the issue matched", async () => {
    const fake = fakeGitHub([
      { match: /\/git\/trees\/main/, body: { tree } },
      {
        match: "/repos/o/r/commits?sha=main&per_page=10",
        body: [{ sha: "a" }, { sha: "b" }, { sha: "big" }],
      },
      {
        match: "/repos/o/r/commits/a",
        body: { sha: "a", files: [{ filename: "src/codec.py" }, { filename: "src/vaults.py" }] },
      },
      { match: "/repos/o/r/commits/b", body: { sha: "b", files: [{ filename: "src/codec.py" }] } },
      { match: "/repos/o/r/commits/big", body: { sha: "big", files: many } },
    ]);
    const gh = new GitHubClient({ token: undefined, fetch: fake.fetch });
    const ctx = await buildBriefingContext(gh, "o/r", { title: "zzz", body: "" }, { ref: "main" });
    expect(ctx.candidates.map((c) => c.path)).toEqual(["src/codec.py", "src/vaults.py"]);
    expect(ctx.candidates[0]?.reasons[0]).toContain("changed in 2 of the last 10 commits");
    expect(fake.calls.some((c) => c.includes("path="))).toBe(false);
  });

  it("returns no candidates when the repo has no readable history either", async () => {
    const fake = fakeGitHub([{ match: /\/git\/trees\/main/, body: { tree } }]);
    const gh = new GitHubClient({ token: undefined, fetch: fake.fetch });
    const ctx = await buildBriefingContext(gh, "o/r", { title: "zzz", body: "" }, { ref: "main" });
    expect(ctx.candidates).toEqual([]);
  });
});
