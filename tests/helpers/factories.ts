import type { GhIssue, GhPull, GhRepo, GhTimelineEvent } from "@/lib/github/types";

export const NOW = new Date("2026-12-02T12:00:00Z");
export const daysAgo = (d: number, from = NOW) => new Date(from.getTime() - d * 86_400_000).toISOString();

export function ghRepo(fullName: string, over: Partial<GhRepo> = {}): GhRepo {
  return {
    full_name: fullName,
    stargazers_count: 1200,
    archived: false,
    default_branch: "main",
    pushed_at: daysAgo(2),
    size: 5000,
    topics: ["cli", "typescript"],
    language: "TypeScript",
    license: { spdx_id: "MIT", key: "mit" },
    ...over,
  };
}

export function ghIssue(repo: string, number: number, over: Partial<GhIssue> = {}): GhIssue {
  return {
    number,
    title: `Issue ${number} in ${repo}`,
    body: "Fix the typo in `src/utils/format.ts` where the date is printed.",
    html_url: `https://github.com/${repo}/issues/${number}`,
    repository_url: `https://api.github.com/repos/${repo}`,
    state: "open",
    user: { login: "reporter", id: 1 },
    labels: [{ name: "good first issue" }],
    assignee: null,
    assignees: [],
    comments: 1,
    created_at: daysAgo(5),
    updated_at: daysAgo(1),
    ...over,
  };
}

export function ghPull(number: number, over: Partial<GhPull> = {}): GhPull {
  return {
    number,
    html_url: `https://github.com/o/r/pull/${number}`,
    title: `PR ${number}`,
    state: "closed",
    user: { login: `newbie${number}`, id: 100 + number },
    author_association: "FIRST_TIME_CONTRIBUTOR",
    created_at: daysAgo(30),
    closed_at: daysAgo(28),
    merged_at: daysAgo(28),
    ...over,
  };
}

export function commentEvent(
  login: string,
  body: string,
  createdAt: string,
  assoc: GhTimelineEvent["author_association"] = "NONE",
): GhTimelineEvent {
  return {
    event: "commented",
    user: { login, id: 9 },
    actor: { login, id: 9 },
    body,
    created_at: createdAt,
    author_association: assoc,
  };
}

export function crossRefEvent(repo: string, prNumber: number, state: "open" | "closed"): GhTimelineEvent {
  return {
    event: "cross-referenced",
    created_at: daysAgo(1),
    source: {
      type: "issue",
      issue: {
        number: prNumber,
        html_url: `https://github.com/${repo}/pull/${prNumber}`,
        state,
        repository_url: `https://api.github.com/repos/${repo}`,
        pull_request: { url: `https://api.github.com/repos/${repo}/pulls/${prNumber}`, merged_at: null },
      },
    },
  };
}
