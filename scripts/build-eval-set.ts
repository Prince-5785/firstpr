/**
 * Builds eval/cases.json: 50 closed issues whose fixing PR is known (PROOF_PLAN §2).
 *   GITHUB_TOKEN=$(gh auth token) npm run eval:build -- [--count 50] [--window 2026-05-01..2026-10-31]
 * Mix: at least 6 languages and 30 repos (max 2 cases per repo). Responses cached in data/raw-eval.
 */
import { mkdir, writeFile } from "node:fs/promises";
import { parseArgs } from "node:util";
import { caseFromPr, searchCandidatePrs } from "../src/eval/cases";
import type { EvalCase } from "../src/eval/run";
import { GitHubClient } from "../src/lib/github/client";
import { createDiskFetch } from "../src/lib/github/diskFetch";

const { values } = parseArgs({
  options: {
    count: { type: "string", default: "50" },
    window: { type: "string", default: "2026-05-01..2026-10-31" },
  },
});
const COUNT = Number(values.count);
const LANGUAGES = ["TypeScript", "JavaScript", "Python", "Go", "Rust", "Java", "Ruby", "C++"];
const PER_LANGUAGE = Math.ceil(COUNT / LANGUAGES.length) + 1;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const gh = new GitHubClient({
  token: process.env.GITHUB_TOKEN,
  fetch: createDiskFetch("data/raw-eval", "cache", fetch, undefined, { retries: 6, backoffMs: 60_000 }),
});
const cases: (EvalCase & { language: string })[] = [];
const perRepo = new Map<string, number>();

for (const language of LANGUAGES) {
  await sleep(2100);
  const prs = await searchCandidatePrs(gh, language, values.window as string);
  let added = 0;
  for (const pr of prs) {
    if (added >= PER_LANGUAGE || cases.length >= COUNT) break;
    if ((perRepo.get(pr.repo) ?? 0) >= 2) continue;
    const c = await caseFromPr(gh, pr.repo, pr.number).catch(() => null);
    if (!c) continue;
    cases.push({ ...c, language });
    perRepo.set(pr.repo, (perRepo.get(pr.repo) ?? 0) + 1);
    added++;
  }
  console.log(`${language}: ${added} cases (total ${cases.length})`);
}

await mkdir("eval", { recursive: true });
await writeFile("eval/cases.json", JSON.stringify(cases, null, 2) + "\n");
console.log(
  `Wrote ${cases.length} cases from ${perRepo.size} repos, ${new Set(cases.map((c) => c.language)).size} languages`,
);
