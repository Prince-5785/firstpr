/** Text detectors over CONTRIBUTING.md / README (SPEC F2, F3, F5). */

const RESTRICTION_PATTERNS: [RegExp, string][] = [
  [
    /(pull requests?|prs?)[^.\n]{0,60}\bfrom (outside|external|non-member|third[- ]party) contributors?[^.\n]{0,40}\b(are|will be) (automatically )?(closed|rejected|not accepted)/i,
    "PRs from outside contributors are closed",
  ],
  [
    /\b(we|this project) (do(es)? not|don'?t|no longer) accept[^.\n]{0,30}\b(pull requests?|prs?|contributions?)\b/i,
    "Project does not accept outside PRs",
  ],
  [
    /\b(pull requests?|prs?)[^.\n]{0,30}\b(are|is) (only )?(accepted|allowed) (only )?from (collaborators|maintainers|team members|members)/i,
    "Only collaborators can open PRs",
  ],
  [
    /\b(not accepting|closed to) (outside |external )?(contributions|pull requests|prs)\b/i,
    "Not accepting contributions",
  ],
];

const ASSIGN_FIRST =
  /\b(must|should|need to|please|wait to) (be |get )?assigned\b|\bget assigned (first|before)\b|\bbefore (opening|submitting|starting)[^.\n]{0,40}\b(assigned|assignment)\b|\bassigned (to you )?before (opening|submitting|working)/i;

const AI_SENTENCE =
  /[^.\n]*\b(ai[- ]generated|ai[- ]assisted|generative ai|llms?|large language models?|chatgpt|copilot|claude|artificial intelligence|\bai tools?|\bai\b)[^.\n]*[.\n]?/gi;

export interface PrRestriction {
  restricted: boolean;
  reason: string | null;
}

export function detectPrRestriction(text: string): PrRestriction {
  for (const [re, reason] of RESTRICTION_PATTERNS) {
    if (re.test(text)) return { restricted: true, reason };
  }
  return { restricted: false, reason: null };
}

export function requiresAssignment(text: string): boolean {
  return ASSIGN_FIRST.test(text);
}

/** The first sentences of CONTRIBUTING that talk about AI contributions, or null. */
export function extractAiPolicy(text: string): string | null {
  const sentences = [...text.matchAll(AI_SENTENCE)]
    .map((m) =>
      m[0]
        .replace(/[#>*_`]/g, "")
        .replace(/\s+/g, " ")
        .trim(),
    )
    .filter(
      (s) =>
        s.length > 15 &&
        /\b(contribut|pr|pull request|submit|disclos|allow|accept|prohibit|ban|must|may not|should|policy)/i.test(
          s,
        ),
    );
  if (sentences.length === 0) return null;
  const joined = [...new Set(sentences)].slice(0, 2).join(" ");
  return joined.length > 280 ? joined.slice(0, 277) + "…" : joined;
}

export interface ContributionRules {
  assignmentRequired: boolean;
  testCommand: string | null;
  commitFormat: string | null;
  aiPolicy: string | null;
}

const TEST_CMD =
  /(?:^|\n|`)\s*((?:npm|pnpm|yarn|bun) (?:run )?test[\w:-]*|cargo test|go test [^\s`]+|pytest[^\n`]*|python -m pytest[^\n`]*|make test|tox|mvn test|gradle test|\.\/gradlew test|bundle exec rspec|rake test|dotnet test|mix test|npx (?:vitest|jest)[^\n`]*)/i;

export function extractContributionRules(contributing: string): ContributionRules {
  const test = TEST_CMD.exec(contributing);
  let commitFormat: string | null = null;
  if (/conventional ?commits/i.test(contributing))
    commitFormat = "Conventional Commits (e.g. `fix: correct typo in README`)";
  else if (/\bsigned-off-by\b|\bdco\b|developer certificate of origin/i.test(contributing))
    commitFormat = "Sign off each commit (`git commit -s`, DCO)";
  else if (/commit message/i.test(contributing)) {
    const line = /[^\n]*commit message[^\n]*/i.exec(contributing)?.[0] ?? "";
    commitFormat =
      line
        .replace(/[#>*_`]/g, "")
        .trim()
        .slice(0, 200) || null;
  }
  return {
    assignmentRequired: requiresAssignment(contributing),
    testCommand: test ? (test[1] as string).trim() : null,
    commitFormat,
    aiPolicy: extractAiPolicy(contributing),
  };
}
