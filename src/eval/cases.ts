import type { GitHubClient } from "../lib/github/client";
import type { GhIssue, GhSearchResult } from "../lib/github/types";
import { isSearchablePath, isTestPath } from "../domain/briefing";
import type { EvalCase } from "./run";

interface PullDetail {
  number: number;
  user?: { login: string } | null;
  html_url: string;
  body: string | null;
  merged_at: string | null;
  base: { sha: string; repo: { full_name: string } };
}

const CLOSES = /\b(?:close[sd]?|fix(?:e[sd])?|resolve[sd]?)\s*:?\s+#(\d+)\b/i;

/** The issue number a PR body closes in the same repo, or null. */
export function closedIssueNumber(body: string | null): number | null {
  const m = CLOSES.exec(body ?? "");
  return m ? Number(m[1]) : null;
}

/** Keep PRs that change 1–5 non-test files (beginner-sized, PROOF_PLAN §2). */
export function expectedFiles(files: { filename: string; status: string }[]): string[] | null {
  // Lock files and generated output aren't something a briefing should point to.
  const nonTest = files
    .filter((f) => !isTestPath(f.filename) && isSearchablePath(f.filename) && f.status !== "added" && f.status !== "removed")
    .map((f) => f.filename);
  if (nonTest.length < 1 || nonTest.length > 5) return null;
  if (files.some((f) => f.status === "added" && !isTestPath(f.filename))) return null;
  return nonTest;
}

export async function caseFromPr(gh: GitHubClient, repo: string, prNumber: number): Promise<EvalCase | null> {
  const pr = await gh.getOrNull<PullDetail>(`/repos/${repo}/pulls/${prNumber}`);
  if (!pr?.merged_at || pr.user?.login.endsWith("[bot]")) return null;
  const issueNumber = closedIssueNumber(pr.body);
  if (!issueNumber) return null;
  const issue = await gh.getOrNull<GhIssue>(`/repos/${repo}/issues/${issueNumber}`);
  if (!issue || issue.pull_request || (issue.body ?? "").trim().length < 30) return null;
  const files = await gh.getOrNull<{ filename: string; status: string }[]>(`/repos/${repo}/pulls/${prNumber}/files?per_page=100`);
  const expected = expectedFiles(files ?? []);
  if (!expected) return null;
  return { issue_url: `https://github.com/${repo}/issues/${issueNumber}`, base_sha: pr.base.sha, expected_files: expected, pr_url: pr.html_url };
}

export async function searchCandidatePrs(gh: GitHubClient, language: string, window: string): Promise<{ repo: string; number: number }[]> {
  const q = encodeURIComponent(`is:pr is:merged linked:issue language:"${language}" merged:${window}`);
  const res = await gh.getOrNull<GhSearchResult<GhIssue>>(`/search/issues?q=${q}&sort=updated&order=desc&per_page=100`);
  return (res?.items ?? []).map((i) => ({ repo: i.repository_url.replace("https://api.github.com/repos/", ""), number: i.number }));
}
