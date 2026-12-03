import type { GhIssue, GhTimelineEvent } from "@/lib/github/types";
import type { FakeRoute } from "./fakeGithub";
import { commentEvent, crossRefEvent, daysAgo, ghIssue, ghPull, ghRepo } from "./factories";

export interface RepoOpts {
  pushedDaysAgo?: number;
  archived?: boolean;
  contributing?: string | null;
  readme?: string;
  mergedOfTen?: number;
  stars?: number;
  topics?: string[];
  noLicense?: boolean;
}

/** Fake GitHub routes for one repo: metadata, closed PRs, reviews/comments, community profile, docs. */
export function repoRoutes(name: string, o: RepoOpts = {}): FakeRoute[] {
  const merged = o.mergedOfTen ?? 8;
  const pulls = Array.from({ length: 10 }, (_, i) =>
    ghPull(i + 1, {
      merged_at: i < merged ? daysAgo(20 + i) : null,
      created_at: daysAgo(25 + i),
      closed_at: daysAgo(20 + i),
    }),
  );
  const contributing =
    o.contributing === undefined
      ? "Please wait to be assigned. Run `npm test`. AI-assisted PRs must be disclosed in the PR description."
      : o.contributing;
  return [
    {
      match: `/repos/${name}`,
      body: ghRepo(name, {
        pushed_at: daysAgo(o.pushedDaysAgo ?? 2),
        archived: o.archived ?? false,
        stargazers_count: o.stars ?? 1200,
        topics: o.topics ?? ["cli", "typescript"],
        license: o.noLicense ? null : { spdx_id: "MIT", key: "mit" },
      }),
    },
    { match: `/repos/${name}/pulls`, body: pulls },
    {
      match: new RegExp(`^/repos/${name}/issues/\\d+/comments`),
      handler: (url) =>
        /\/issues\/(\d+)\/comments/.exec(url.pathname)?.[1] &&
        Number(/\/issues\/(\d+)\/comments/.exec(url.pathname)?.[1]) <= 10
          ? {
              body: [
                {
                  id: 1,
                  user: { login: "maint", id: 2 },
                  body: "Thanks!",
                  created_at: daysAgo(24),
                  author_association: "MEMBER",
                },
              ],
            }
          : undefined,
    },
    { match: new RegExp(`^/repos/${name}/pulls/\\d+/reviews`), body: [] },
    {
      match: `/repos/${name}/community/profile`,
      body: {
        files: {
          contributing:
            contributing === null
              ? null
              : { url: `https://api.github.com/repos/${name}/contents/CONTRIBUTING.md` },
          license: o.noLicense ? null : { spdx_id: "MIT" },
          code_of_conduct: { url: "x" },
        },
      },
    },
    {
      match: `/repos/${name}/contents/CONTRIBUTING.md`,
      body: contributing ?? "",
      headers: { "content-type": "text/plain" },
      status: contributing === null ? 404 : 200,
    },
    {
      match: `/repos/${name}/readme`,
      body: o.readme ?? `# ${name}\n\nnpm install && npm test`,
      headers: { "content-type": "text/plain" },
    },
  ];
}

export function timelineRoute(repo: string, number: number, events: GhTimelineEvent[]): FakeRoute {
  return { match: `/repos/${repo}/issues/${number}/timeline`, body: events };
}

export function issueRoute(issue: GhIssue): FakeRoute {
  const repo = issue.repository_url.replace("https://api.github.com/repos/", "");
  return { match: `/repos/${repo}/issues/${issue.number}`, body: issue };
}

/** A realistic finder scenario: one good repo plus every kind of issue the hard filters must hide. */
export function finderScenario() {
  const good1 = ghIssue("good/repo", 1, {
    title: "Fix date typo",
    labels: [{ name: "good first issue" }, { name: "documentation" }],
  });
  const assigned = ghIssue("good/repo", 2, {
    assignee: { login: "someone", id: 5 },
    assignees: [{ login: "someone", id: 5 }],
  });
  const linked = ghIssue("good/repo", 3, { title: "Has a PR" });
  const crowded = ghIssue("good/repo", 4, { title: "Crowded one" });
  const dead = ghIssue("dead/repo", 1);
  const closedDoor = ghIssue("closed/door", 1);
  const archived = ghIssue("old/archive", 1);
  const items = [good1, assigned, linked, crowded, dead, closedDoor, archived];
  const routes: FakeRoute[] = [
    {
      match: /^\/search\/issues\?q=is:issue is:open no:assignee/,
      body: { total_count: items.length, incomplete_results: false, items },
    },
    ...repoRoutes("good/repo"),
    ...repoRoutes("dead/repo", { pushedDaysAgo: 200 }),
    ...repoRoutes("closed/door", { contributing: "Pull requests from outside contributors will be closed." }),
    ...repoRoutes("old/archive", { archived: true }),
    timelineRoute("good/repo", 1, [commentEvent("maint", "Good catch", daysAgo(1), "MEMBER")]),
    timelineRoute("good/repo", 3, [crossRefEvent("good/repo", 99, "open")]),
    timelineRoute("good/repo", 4, [
      commentEvent("x", "can I work on this?", daysAgo(1)),
      commentEvent("y", "I'd like to take this", daysAgo(2)),
    ]),
    issueRoute(good1),
    issueRoute(assigned),
    issueRoute(linked),
    issueRoute(crowded),
  ];
  return { routes, good1, assigned, linked, crowded };
}
