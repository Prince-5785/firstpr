import { mapLimit, sleep } from "../lib/async";
import type { GitHubClient } from "../lib/github/client";
import type { GhCodeSearchItem, GhCommit, GhSearchResult, GhTree } from "../lib/github/types";
import {
  extractKeywords,
  isSearchablePath,
  isTestPath,
  rankCandidates,
  type Candidate,
} from "../domain/briefing";

const MAX_CODE_SEARCHES = 3;
const SNIPPET_LINES = 150;
/** Tree matching is free (no API calls), so it uses more keywords than code search. */
const MAX_TREE_KEYWORDS = 20;
/** Past commits of the top file to read for files changed alongside it. */
const CO_CHANGE_COMMITS = 3;
/** Recent repo commits read when nothing matched the issue, to suggest the most-changed files. */
const FALLBACK_COMMITS = 10;

export interface BriefingContext {
  ref: string;
  treePaths: string[];
  treeSet: Set<string>;
  keywords: string[];
  candidates: Candidate[];
  snippets: Map<string, string | null>;
  readme: string;
  contributing: string;
}

export interface ContextOptions {
  /** Branch or commit to read the tree and files at. The eval passes the fix PR's base SHA. */
  ref: string;
  /** Sleep before each code search call (code search allows 10/min); scripts set this. */
  codeSearchDelayMs?: number;
}

function firstLines(text: string, n = SNIPPET_LINES): string {
  return text.split("\n").slice(0, n).join("\n");
}

/** Steps 1–2 of SPEC F5: tree, docs, keywords → code search + tree matches → top 10, snippets of top 5. */
export async function buildBriefingContext(
  gh: GitHubClient,
  repo: string,
  issue: { title: string; body: string },
  opts: ContextOptions,
): Promise<BriefingContext> {
  const [tree, readme] = await Promise.all([
    gh.getOrNull<GhTree>(`/repos/${repo}/git/trees/${encodeURIComponent(opts.ref)}?recursive=1`),
    gh.getOrNull<string>(`/repos/${repo}/readme?ref=${encodeURIComponent(opts.ref)}`, {
      accept: "application/vnd.github.raw+json",
    }),
  ]);
  const treePaths = (tree?.tree ?? []).filter((t) => t.type === "blob").map((t) => t.path);
  const treeSet = new Set(treePaths);
  // Read while code search and history run below; awaited at the end.
  const contributing = readContributing(gh, repo, opts.ref, treePaths);
  const keywords = extractKeywords(issue.title, issue.body, MAX_TREE_KEYWORDS);

  // Code search only covers the default branch: keep hits that also exist at `ref` (PROOF_PLAN §2).
  const codeHits = new Map<string, string[]>();
  if (gh.authenticated) {
    const searchable = keywords.filter((k) => k.length >= 4).slice(0, MAX_CODE_SEARCHES);
    for (const kw of searchable) {
      if (opts.codeSearchDelayMs) await sleep(opts.codeSearchDelayMs);
      const q = encodeURIComponent(`${kw.includes(" ") ? `"${kw}"` : kw} repo:${repo}`);
      const res = await gh
        .getOrNull<GhSearchResult<GhCodeSearchItem>>(`/search/code?q=${q}&per_page=10`)
        .catch(() => null);
      for (const item of res?.items ?? []) {
        if (!treeSet.has(item.path) || !isSearchablePath(item.path)) continue;
        codeHits.set(item.path, [...(codeHits.get(item.path) ?? []), kw]);
      }
    }
  }

  const first = rankCandidates(treePaths, keywords, codeHits);
  const coChanged = await coChangedFiles(
    gh,
    repo,
    opts.ref,
    first.find((c) => !isTestPath(c.path))?.path,
    treeSet,
  );
  let candidates = rankCandidates(treePaths, keywords, codeHits, coChanged).slice(0, 10);
  if (candidates.length === 0) candidates = await mostChangedFiles(gh, repo, opts.ref, treeSet);
  const snippets = new Map<string, string | null>();
  await mapLimit(candidates.slice(0, 5), 5, async (c) => {
    const text = await gh.getFileText(repo, c.path, opts.ref).catch(() => null);
    snippets.set(c.path, typeof text === "string" ? firstLines(text) : null);
  });

  return {
    ref: opts.ref,
    treePaths,
    treeSet,
    keywords,
    candidates,
    snippets,
    readme: readme ?? "",
    contributing: await contributing,
  };
}

/** File lists of the last `n` commits before `ref` (optionally only those touching `path`); big refactors skipped. */
async function recentCommitFiles(
  gh: GitHubClient,
  repo: string,
  ref: string,
  n: number,
  path?: string,
): Promise<string[][]> {
  const pathQ = path ? `&path=${encodeURIComponent(path)}` : "";
  const commits =
    (await gh
      .getOrNull<GhCommit[]>(`/repos/${repo}/commits?sha=${encodeURIComponent(ref)}${pathQ}&per_page=${n}`)
      .catch(() => null)) ?? [];
  const lists = await mapLimit(commits.slice(0, n), 5, async (c) => {
    const full = await gh.getOrNull<GhCommit>(`/repos/${repo}/commits/${c.sha}`).catch(() => null);
    return (full?.files ?? []).map((f) => f.filename);
  });
  return lists.filter((files) => files.length <= 20); // big refactors say nothing about this issue
}

/** Files changed in the same past commits as `top` (history up to `ref` only, so the eval can't see the fix). */
async function coChangedFiles(
  gh: GitHubClient,
  repo: string,
  ref: string,
  top: string | undefined,
  treeSet: Set<string>,
): Promise<Map<string, string[]>> {
  const out = new Map<string, string[]>();
  if (!top) return out;
  for (const files of await recentCommitFiles(gh, repo, ref, CO_CHANGE_COMMITS, top))
    for (const f of files) if (f !== top && treeSet.has(f)) out.set(f, [...(out.get(f) ?? []), top]);
  return out;
}

/** Fallback when nothing in the issue matched a file: the files the repo changed most often lately. */
async function mostChangedFiles(
  gh: GitHubClient,
  repo: string,
  ref: string,
  treeSet: Set<string>,
): Promise<Candidate[]> {
  const counts = new Map<string, number>();
  for (const files of await recentCommitFiles(gh, repo, ref, FALLBACK_COMMITS))
    for (const f of files)
      if (treeSet.has(f) && isSearchablePath(f) && !isTestPath(f)) counts.set(f, (counts.get(f) ?? 0) + 1);
  return [...counts]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, 5)
    .map(([path, n]) => ({
      path,
      score: n,
      reasons: [
        `nothing in the issue matched a file; changed in ${n} of the last ${FALLBACK_COMMITS} commits`,
      ],
    }));
}

/** Where GitHub itself looks for CONTRIBUTING: root, .github/ or docs/, any case or extension. */
const CONTRIBUTING = /^(?:\.github\/|docs\/)?contributing(?:\.[a-z]+)?$/i;

/** The guide found in the tree (root first), so it costs one request, or none when the repo has no guide. */
function readContributing(gh: GitHubClient, repo: string, ref: string, treePaths: string[]): Promise<string> {
  const path = treePaths
    .filter((p) => CONTRIBUTING.test(p))
    .sort((a, b) => a.split("/").length - b.split("/").length)[0];
  if (!path) return Promise.resolve("");
  // Handled now, not at the later await: an unhandled rejection in between would crash the process.
  return gh.getFileText(repo, path, ref).then(
    (text) => text ?? "",
    () => "",
  );
}
