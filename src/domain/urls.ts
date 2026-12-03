const NAME = "[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})";
const REPO_NAME = "[A-Za-z0-9._-]{1,100}";
const ISSUE_URL = new RegExp(`^https://github\\.com/(${NAME})/(${REPO_NAME})/issues/([1-9][0-9]{0,9})$`);
const REPO_FULL = new RegExp(`^(${NAME})/(${REPO_NAME})$`);

export interface IssueRef {
  owner: string;
  repo: string;
  number: number;
  /** owner/repo */
  fullName: string;
  url: string;
}

/** Strict issue URL check (SPEC §9): only https://github.com/{owner}/{repo}/issues/{n}. */
export function parseIssueUrl(input: string): IssueRef | null {
  const m = ISSUE_URL.exec(input.trim());
  if (!m) return null;
  const [, owner, repo, num] = m as unknown as [string, string, string, string];
  if (repo === "." || repo === "..") return null;
  return {
    owner,
    repo,
    number: Number(num),
    fullName: `${owner}/${repo}`,
    url: issueUrl(`${owner}/${repo}`, Number(num)),
  };
}

export function issueUrl(fullName: string, number: number): string {
  return `https://github.com/${fullName}/issues/${number}`;
}

export function isRepoFullName(input: string): boolean {
  const m = REPO_FULL.exec(input);
  return Boolean(m) && !input.endsWith("/.") && !input.endsWith("/..");
}

/** "https://api.github.com/repos/o/r" → "o/r" */
export function repoFromApiUrl(url: string): string {
  return url.replace(/^https:\/\/api\.github\.com\/repos\//, "");
}

export function repoFromIssueUrl(url: string): string {
  return url.replace(/^https:\/\/github\.com\//, "").replace(/\/(issues|pull)\/\d+$/, "");
}
