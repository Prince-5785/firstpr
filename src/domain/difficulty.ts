export type Difficulty = "easy" | "medium" | "hard";

export interface DifficultyInput {
  labels: string[];
  body: string;
  comments: number;
  /** Repo size in KB (GitHub `size`); used as a proxy for "> 5k files". */
  repoSizeKb: number;
  /** Exact file count when known (from a tree fetch). */
  fileCount?: number;
}

export interface DifficultyResult {
  level: Difficulty;
  points: number;
  reasons: string[];
}

const EASY_LABELS = ["docs", "documentation", "typo", "easy", "first-timers-only"];
const HARD_LABELS = ["refactor", "performance", "perf"];
const FILE_REF = /(?:^|[\s`'"(])((?:[\w.-]+\/)*[\w-]+\.[a-z]{1,6})(?=$|[\s`'"),:])/gi;
// Proxy for "more than 5k files": ~200 MB of repo data.
const LARGE_REPO_KB = 200_000;

export function mentionedFiles(body: string): string[] {
  const out = new Set<string>();
  for (const m of body.matchAll(FILE_REF)) {
    const f = m[1] as string;
    if (!/^\d+\.\d+/.test(f) && !/^https?:/.test(f)) out.add(f);
  }
  return [...out];
}

function mentionedModules(body: string): number {
  const dirs = new Set(
    mentionedFiles(body)
      .filter((f) => f.includes("/"))
      .map((f) => f.split("/").slice(0, -1).join("/")),
  );
  return dirs.size;
}

/** Rule-based difficulty (SPEC F4). Negative points are easier, positive harder. */
export function estimateDifficulty(input: DifficultyInput): DifficultyResult {
  const labels = input.labels.map((l) => l.toLowerCase());
  const has = (l: string) => labels.some((x) => x === l || x.includes(l));
  const reasons: string[] = [];
  let points = 0;

  for (const l of EASY_LABELS) {
    if (has(l)) {
      points -= 2;
      reasons.push(`label "${l}"`);
    }
  }
  const body = input.body ?? "";
  if (body.trim().length < 400) {
    points -= 1;
    reasons.push("short description");
  }
  const files = mentionedFiles(body);
  if (files.length === 1) {
    points -= 1;
    reasons.push("names exactly one file");
  }

  if (has("bug") && (has("needs-investigation") || has("needs investigation"))) {
    points += 3;
    reasons.push("bug that needs investigation");
  }
  for (const l of HARD_LABELS) {
    if (has(l)) {
      points += 2;
      reasons.push(`label "${l}"`);
    }
  }
  if (input.comments > 10) {
    points += 2;
    reasons.push(`${input.comments} comments`);
  }
  if (mentionedModules(body) >= 3) {
    points += 2;
    reasons.push("touches several modules");
  }
  const large = input.fileCount !== undefined ? input.fileCount > 5000 : input.repoSizeKb > LARGE_REPO_KB;
  if (large) {
    points += 1;
    reasons.push("very large repo");
  }

  const level: Difficulty = points <= -2 ? "easy" : points >= 2 ? "hard" : "medium";
  if (reasons.length === 0) reasons.push("no strong signals");
  return { level, points, reasons };
}
