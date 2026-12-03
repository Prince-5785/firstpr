import { describe, expect, it } from "vitest";
import {
  extractKeywords,
  isAgentOrStatusDoc,
  isSearchablePath,
  isTestPath,
  rankCandidates,
  sourceNameForTest,
  validateBriefing,
  type LlmBriefing,
} from "@/domain/briefing";

const raw: LlmBriefing = {
  summary: "Explain ```js\nfix()\n``` the bug",
  likely_files: [
    { path: "src/a.ts", why: "has it" },
    { path: "./src/b.ts", why: "also" },
    { path: "src/a.ts", why: "duplicate" },
    { path: "made/up.ts", why: "invented" },
  ],
  setup_steps: [" npm i ", ""],
  plan: ["step", "```ts\ncode\n```"],
  questions_to_ask_maintainer: ["Should X?", " "],
  claim_comment_draft: "Can I work on this?",
};

describe("validateBriefing", () => {
  it("drops paths that are not in the tree and reports them", () => {
    const v = validateBriefing(raw, new Set(["src/a.ts", "src/b.ts"]));
    expect(v.likely_files.map((f) => f.path)).toEqual(["src/a.ts", "src/b.ts"]);
    expect(v.dropped_paths).toEqual(["made/up.ts"]);
    expect(v.files_confident).toBe(true);
  });

  it("says not confident when no path survives", () => {
    const v = validateBriefing(raw, new Set());
    expect(v.likely_files).toEqual([]);
    expect(v.files_confident).toBe(false);
  });

  it("removes code blocks from summary and plan (never generate the fix)", () => {
    const v = validateBriefing(raw, new Set());
    expect(v.summary).not.toContain("```");
    expect(v.plan).toEqual(["step"]);
    expect(v.setup_steps).toEqual(["npm i"]);
    expect(v.questions_to_ask_maintainer).toEqual(["Should X?"]);
  });

  it("replaces a bare 'can I work on this?' claim with a real question", () => {
    const v = validateBriefing(raw, new Set());
    expect(v.claim_comment_draft).toBe("Should X?");
  });

  it("appends a question to a claim without one", () => {
    const v = validateBriefing(
      {
        ...raw,
        claim_comment_draft: "I'd like to help with this.",
        questions_to_ask_maintainer: ["Is the API stable"],
      },
      new Set(),
    );
    expect(v.claim_comment_draft).toBe("I'd like to help with this.\n\nIs the API stable?");
  });

  it("falls back to a generic question when the model gave none", () => {
    const v = validateBriefing(
      { ...raw, claim_comment_draft: "Hello", questions_to_ask_maintainer: [] },
      new Set(),
    );
    expect(v.claim_comment_draft).toContain("?");
  });

  it("keeps a good claim comment untouched", () => {
    const v = validateBriefing(
      { ...raw, claim_comment_draft: "Hi! Should the fix also cover UTC? Happy to be assigned." },
      new Set(),
    );
    expect(v.claim_comment_draft).toBe("Hi! Should the fix also cover UTC? Happy to be assigned.");
  });
});

describe("extractKeywords", () => {
  it("prefers backticked identifiers, file names and quoted errors", () => {
    const k = extractKeywords(
      "parseDate crashes",
      'Calling `parseDate()` in src/date/parse.ts throws "Invalid time value for input" on snake_case_input.',
    );
    expect(k[0]).toBe("parseDate");
    expect(k).toContain("src/date/parse.ts");
    expect(k).toContain("Invalid time value for input");
    expect(k).toContain("snake_case_input");
  });
  it("skips URLs and stop words and respects the limit", () => {
    const k = extractKeywords(
      "this that",
      "see https://example.com/file.ts for more details about something",
      3,
    );
    expect(k.some((x) => x.includes("example.com"))).toBe(false);
    expect(k.length).toBeLessThanOrEqual(3);
  });
  it("handles an empty body", () => {
    expect(extractKeywords("Button colour", "")).toEqual(["button", "colour"]);
  });
});

describe("rankCandidates", () => {
  const tree = [
    "src/date/parse.ts",
    "src/date/format.ts",
    "test/parse.test.ts",
    "node_modules/x/parse.js",
    "logo.png",
    "README.md",
  ];
  it("ranks exact path and filename matches above code hits, skips ignored paths", () => {
    const r = rankCandidates(tree, ["src/date/parse.ts", "format"], new Map([["README.md", ["format"]]]));
    expect(r[0]?.path).toBe("src/date/parse.ts");
    expect(r.map((c) => c.path)).not.toContain("node_modules/x/parse.js");
    expect(r.map((c) => c.path)).toContain("src/date/format.ts");
  });
  it("deprioritises tests", () => {
    const r = rankCandidates(tree, ["parse"], new Map());
    expect(r[0]?.path).toBe("src/date/parse.ts");
    expect(r[1]?.path).toBe("test/parse.test.ts");
  });
  it("adds code search hits", () => {
    const r = rankCandidates(
      tree,
      [],
      new Map([
        ["src/date/format.ts", ["Invalid", "time"]],
        ["logo.png", ["x"]],
      ]),
    );
    expect(r).toEqual([
      { path: "src/date/format.ts", score: 8, reasons: ['code mentions "Invalid"', 'code mentions "time"'] },
    ]);
  });
  it("matches names that contain a keyword", () => {
    expect(rankCandidates(["src/dateFormatter.ts"], ["formatter"], new Map())[0]?.reasons[0]).toContain(
      "contains",
    );
  });
});

describe("path helpers", () => {
  it("isTestPath", () => {
    expect(isTestPath("tests/a.ts")).toBe(true);
    expect(isTestPath("src/a.spec.ts")).toBe(true);
    expect(isTestPath("pkg/a_test.go")).toBe(true);
    expect(isTestPath("src/test_utils.py")).toBe(true);
    expect(isTestPath("src/latest.ts")).toBe(false);
  });
  it("isSearchablePath", () => {
    expect(isSearchablePath("src/a.ts")).toBe(true);
    expect(isSearchablePath("dist/a.js")).toBe(false);
    expect(isSearchablePath("package-lock.lock")).toBe(false);
  });
});

describe("retrieval improvements (eval-driven)", () => {
  it("halves agent and status docs unless the issue names them", () => {
    expect(isAgentOrStatusDoc("CLAUDE.md")).toBe(true);
    expect(isAgentOrStatusDoc("src/AGENTS.md")).toBe(true);
    expect(isAgentOrStatusDoc("docs/STATUS_CURRENT.md")).toBe(true);
    expect(isAgentOrStatusDoc(".github/copilot-instructions.md")).toBe(true);
    expect(isAgentOrStatusDoc("README.md")).toBe(false);
    expect(isAgentOrStatusDoc("src/status.ts")).toBe(false);
    const hits = new Map([
      ["CLAUDE.md", ["pool", "vault"]],
      ["src/pool.py", ["pool"]],
    ]);
    const ranked = rankCandidates(["CLAUDE.md", "src/pool.py"], ["pool", "vault"], hits);
    expect(ranked.map((c) => c.path)).toEqual(["src/pool.py", "CLAUDE.md"]);
    const named = rankCandidates(["CLAUDE.md", "src/pool.py"], ["claude.md"], new Map());
    expect(named[0]).toMatchObject({ path: "CLAUDE.md", score: 10 });
  });

  it("strips markdown escapes and :line suffixes from keywords", () => {
    const k = extractKeywords(
      "Crash",
      "see `db/pool.py:95` and \\`setTimeout\\` in models/vaults.py:370:2",
      20,
    );
    expect(k).toContain("db/pool.py");
    expect(k).toContain("models/vaults.py");
    expect(k).toContain("setTimeout");
    expect(k.some((x) => x.includes("\\") || /:\d+$/.test(x))).toBe(false);
  });
  it("ranks a file the issue names above code search hits", () => {
    const tree = ["src/models/vaults.py", "src/db/pool.py", "src/other.py"];
    const hits = new Map([["src/other.py", ["metadata", "vault", "null"]]]);
    const r = rankCandidates(tree, ["models/vaults.py", "install.sh"], hits);
    expect(r[0]?.path).toBe("src/models/vaults.py");
    expect(r[0]?.reasons[0]).toContain("mentioned in the issue");
    const named = rankCandidates(["scripts/install.sh", "x.sh"], ["install.sh"], new Map());
    expect(named[0]?.reasons[0]).toContain('file "install.sh" named in the issue');
  });
  it("maps test files to the file they test", () => {
    expect(sourceNameForTest("src/foo.test.ts")).toBe("foo.ts");
    expect(sourceNameForTest("tests/unit/score.spec.js")).toBe("score.js");
    expect(sourceNameForTest("pkg/a/b_test.go")).toBe("b.go");
    expect(sourceNameForTest("tests/test_x.py")).toBe("x.py");
    expect(sourceNameForTest("src/test/java/x/FooTest.java")).toBe("Foo.java");
    expect(sourceNameForTest("systemvm/test/TestCsRedundant.py")).toBe("CsRedundant.py");
    expect(sourceNameForTest("README.md")).toBeNull();
  });
  it("adds the source file of a matched test", () => {
    const r = rankCandidates(
      ["tests/unit/score.test.ts", "src/domain/score.ts", "tests/unit/score.ts"],
      ["score.test.ts"],
      new Map(),
    );
    const src = r.find((c) => c.path === "src/domain/score.ts");
    expect(src?.reasons).toContain("tested by tests/unit/score.test.ts");
    expect(r.find((c) => c.path === "tests/unit/score.ts")?.reasons ?? []).not.toContain(
      "tested by tests/unit/score.test.ts",
    );
  });
  it("adds files changed together with the top file", () => {
    const r = rankCandidates(
      ["a.ts", "b.ts", "logo.png"],
      ["a.ts"],
      new Map(),
      new Map([
        ["b.ts", ["a.ts", "a.ts"]],
        ["logo.png", ["a.ts"]],
      ]),
    );
    expect(r.map((c) => c.path)).toEqual(["a.ts", "b.ts"]);
    expect(r[1]).toEqual({ path: "b.ts", score: 4, reasons: ["changed together with a.ts"] });
  });
});
