import type { IssueCard } from "@/services/finder";
import type { ScorePart } from "@/domain/score";
import type { PrSummary } from "@/domain/prs";
import type { BriefingResponse } from "@/services/briefing";
import type { Dashboard } from "@/services/tracker";

const parts = (p: number[], d: string[]): ScorePart[] => {
  const rows: [ScorePart["key"], string, number][] = [
    ["newcomerMergeRate", "Newcomer merge rate", 24],
    ["responseTime", "Maintainer response time", 25],
    ["issueFreshness", "Issue freshness", 35],
    ["communityFiles", "Community files", 10],
  ];
  return [
    ...rows.map(([key, label, weight], i) => ({
      key,
      label,
      weight,
      value: p[i]! / weight,
      points: p[i]!,
      detail: d[i]!,
      enoughData: i !== 3 || p[i]! > 0,
    })),
    // Real cards always include it; its weight is 0 since the backtest (shown as "not counted").
    {
      key: "noRecentClaim",
      label: "No recent claim",
      weight: 0,
      value: 1,
      points: 0,
      detail: "Nobody claimed it in the last 14 days",
      enoughData: true,
    },
  ];
};

/**
 * Builds every fixture relative to `now`. Called once per request by the server page, which passes the
 * result to client components as props, so server and client render the same "x ago" strings.
 */
export function buildFixtures(now = Date.now()) {
  const ago = (h: number) => new Date(now - h * 3_600_000).toISOString();

  const base: IssueCard = {
    url: "https://github.com/acme/widgets/issues/101",
    repo: "acme/widgets",
    number: 101,
    title: "Fix typo in README install section",
    labels: ["good first issue", "documentation"],
    createdAt: ago(30),
    updatedAt: ago(2),
    ageHours: 30,
    comments: 1,
    pending: false,
    score: 86,
    scoreParts: parts(
      [21, 24, 31, 10],
      ["7 of 8 newcomer PRs merged", "median reply 3 h", "opened 1 day ago", "CONTRIBUTING + templates"],
    ),
    difficulty: { level: "easy", points: -3, reasons: ["docs label", "no code files mentioned"] },
    competition: { claimants: 0, crowded: false },
    license: "MIT",
    noLicense: false,
    aiPolicy: null,
    assignmentRequired: false,
    stars: 12400,
    topics: ["docs"],
    lastActivityAt: ago(2),
    checkedAt: ago(0.05),
    demoted: false,
  };

  const issues: IssueCard[] = [
    base,
    {
      ...base,
      url: "https://github.com/acme/parser/issues/58",
      repo: "acme/parser",
      number: 58,
      title:
        "Fix broken Markdown link: https://github.com/example/tools/blob/78e0cfd8b6c0429a443b07fd39fa9dd53bf44d23/lib/node_modules/%40example/base/lib/main.js#L111",
      labels: ["help wanted", "bug", "typescript", "parser"],
      score: 54,
      scoreParts: parts(
        [12, 15, 22, 5],
        ["3 of 9 newcomer PRs merged", "median reply 2 days", "opened 6 days ago", "CONTRIBUTING only"],
      ),
      difficulty: { level: "medium", points: 1, reasons: ["touches 2 files", "needs tests"] },
      competition: { claimants: 1, crowded: false },
      aiPolicy: "AI-assisted patches must be disclosed in the PR description.",
      assignmentRequired: true,
      stars: 980,
    },
    {
      ...base,
      url: "https://github.com/acme/engine/issues/7",
      repo: "acme/engine",
      number: 7,
      title: "Rework scheduler to avoid priority inversion under load",
      labels: ["performance", "refactor"],
      score: 21,
      scoreParts: parts(
        [2, 6, 9, 0],
        ["0 of 4 newcomer PRs merged", "median reply 9 days", "opened 40 days ago", "no community files"],
      ),
      difficulty: { level: "hard", points: 3, reasons: ["refactor label", "many files"] },
      competition: { claimants: 4, crowded: true },
      license: null,
      noLicense: true,
      demoted: true,
      stars: null,
    },
    {
      ...base,
      url: "https://github.com/acme/new/issues/1",
      repo: "acme/new",
      number: 1,
      score: null,
      scoreParts: [],
      pending: true,
      title: "Score still being computed",
    },
  ];

  const briefing: BriefingResponse = {
    cached: false,
    status: null,
    remainingToday: 9,
    briefing: {
      issue: {
        url: base.url,
        repo: base.repo,
        number: base.number,
        title: base.title,
        updatedAt: ago(2),
      },
      summary:
        "The install section says 'npm instal'. Replace it with 'npm install' and check the other code blocks.",
      likely_files: [
        { path: "README.md", why: "Contains the install section named in the issue." },
        { path: "docs/getting-started.md", why: "Repeats the same command." },
      ],
      files_confident: true,
      dropped_paths: [],
      similar_prs: [
        {
          url: "https://github.com/acme/widgets/pull/90",
          title: "docs: fix typos in usage section",
          mergedAt: ago(200),
          file: "README.md",
        },
      ],
      rules: {
        assignmentRequired: true,
        testCommand: "npm test",
        commitFormat: "Conventional Commits",
        aiPolicy: null,
      },
      setup_steps: ["git clone https://github.com/acme/widgets", "npm install", "npm test"],
      plan: [
        "Comment on the issue to claim it.",
        "Fix the typo in both files.",
        "Open a PR that links the issue.",
      ],
      questions_to_ask_maintainer: ["Should the docs folder be updated in the same PR?"],
      claim_comment_draft:
        "Hi! I'd like to take this one. I'll fix the typo in README.md and docs/getting-started.md.",
      deepwiki_url: "https://deepwiki.com/acme/widgets",
      model: "preview",
      generated_at: ago(0.01),
    },
  };

  const saved = (
    repo: string,
    n: number,
    title: string,
    status: Dashboard["saved"][number]["status"],
    prUrl: string | null = null,
  ): Dashboard["saved"][number] => ({
    userId: 1,
    issueUrl: `https://github.com/${repo}/issues/${n}`,
    repo,
    title,
    status,
    prUrl,
    claimedAt: status === "claimed" ? new Date(now - 72 * 3_600_000) : null,
    createdAt: new Date(now - 96 * 3_600_000),
    updatedAt: new Date(now - 2 * 3_600_000),
    score: 70,
    claimReminder: false,
  });
  const pr = (
    repo: string,
    n: number,
    title: string,
    h: number,
    extra: Partial<PrSummary> = {},
  ): PrSummary => ({
    url: `https://github.com/${repo}/pull/${n}`,
    repo,
    number: n,
    title,
    state: "open",
    mergedAt: null,
    updatedAt: ago(h),
    body: "",
    ...extra,
  });
  const dashboard: Dashboard = {
    saved: [
      saved("acme/widgets", 101, "Fix typo in README install section", "saved"),
      saved("acme/parser", 58, "Handle empty input in tokenizer without throwing", "claimed"),
      saved(
        "acme/cli",
        12,
        "Add --json flag to list command",
        "pr_open",
        "https://github.com/acme/cli/pull/212",
      ),
      saved("acme/engine", 7, "Rework scheduler to avoid priority inversion", "archived"),
    ],
    prs: {
      waiting: [pr("acme/cli", 212, "Add --json flag to list command", 48)],
      changes_requested: [
        pr("acme/parser", 61, "Fix tokenizer crash on empty input", 5, {
          reviewUrl: "https://github.com/acme/parser/pull/61#pullrequestreview-1",
        }),
      ],
      merged: [
        pr("acme/widgets", 90, "docs: fix typos in usage section", 216, {
          state: "closed",
          mergedAt: ago(216),
        }),
      ],
      closed: [],
    },
  };

  return { issues, briefing, dashboard, watchRepos: ["acme/widgets", "acme/parser"] };
}

export type Fixtures = ReturnType<typeof buildFixtures>;
