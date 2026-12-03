import type { IssueCard } from "@/services/finder";
import type { ScorePart } from "@/domain/score";

const ago = (h: number) => new Date(Date.now() - h * 3_600_000).toISOString();

const parts = (p: number[], d: string[]): ScorePart[] => {
  const rows: [ScorePart["key"], string, number][] = [
    ["newcomerMergeRate", "Newcomer merge rate", 24],
    ["responseTime", "Maintainer response time", 25],
    ["issueFreshness", "Issue freshness", 35],
    ["communityFiles", "Community files", 10],
  ];
  return rows.map(([key, label, weight], i) => ({
    key,
    label,
    weight,
    value: p[i]! / weight,
    points: p[i]!,
    detail: d[i]!,
    enoughData: i !== 3 || p[i]! > 0,
  }));
};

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

export const ISSUE_FIXTURES: IssueCard[] = [
  base,
  {
    ...base,
    url: "https://github.com/acme/parser/issues/58",
    repo: "acme/parser",
    number: 58,
    title: "Handle empty input in tokenizer without throwing",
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

export const BRIEF = {
  repo: "acme/widgets",
  number: 101,
  title: "Fix typo in README install section",
  summary:
    "The install section says `npm instal`. Replace it with `npm install` and check the other code blocks.",
  files: [
    { path: "README.md", why: "Contains the install section named in the issue." },
    { path: "docs/getting-started.md", why: "Repeats the same command." },
  ],
  prs: [{ title: "docs: fix typos in usage section", file: "README.md" }],
  setup: ["git clone https://github.com/acme/widgets", "npm install", "npm test"],
  plan: [
    "Comment on the issue to claim it.",
    "Fix the typo in both files.",
    "Open a PR that links the issue.",
  ],
  questions: ["Should the docs folder be updated in the same PR?"],
  claim: "Hi! I'd like to take this one. I'll fix the typo in README.md and docs/getting-started.md.",
};

export const SAVED = [
  { repo: "acme/widgets", status: "Saved", title: "Fix typo in README install section", pr: null },
  { repo: "acme/parser", status: "Claimed", title: "Handle empty input in tokenizer", pr: null },
  { repo: "acme/cli", status: "PR opened", title: "Add --json flag to list command", pr: "#212" },
];

export const PR_GROUPS: [string, { title: string; repo: string; when: string }[]][] = [
  [
    "Waiting for review",
    [{ title: "Add --json flag to list command", repo: "acme/cli", when: "2 days ago" }],
  ],
  ["Changes requested", [{ title: "Fix tokenizer crash", repo: "acme/parser", when: "5 h ago" }]],
  ["Merged", [{ title: "docs: fix typos", repo: "acme/widgets", when: "9 days ago" }]],
  ["Closed", []],
];
