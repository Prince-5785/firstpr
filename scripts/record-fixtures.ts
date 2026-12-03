/**
 * Records real GitHub responses for three repos (active, slow, dead) into tests/fixtures/github,
 * so integration tests replay the exact repo-stats pipeline offline (SPEC §10 fixture tests).
 * Usage: GITHUB_TOKEN=$(gh auth token) npm exec tsx scripts/record-fixtures.ts
 */
import { readdir, readFile, writeFile } from "node:fs/promises";
import { GitHubClient } from "../src/lib/github/client";
import { createDiskFetch } from "../src/lib/github/diskFetch";
import { createLogger } from "../src/lib/logger";
import { RepoStatsService } from "../src/services/repoStats";
import { RepoStatsRepo } from "../src/repositories/repoStats";
import { createPgliteDb } from "../src/lib/db/pglite";
import { migrate } from "../src/lib/db/migrate";

const REPOS = (process.argv[2] ?? "").split(",").filter(Boolean);
if (REPOS.length === 0) {
  console.error("Usage: tsx scripts/record-fixtures.ts owner/active,owner/slow,owner/dead");
  process.exit(1);
}
const now = new Date();
const db = await createPgliteDb();
await migrate(db);
const gh = new GitHubClient({
  token: process.env.GITHUB_TOKEN,
  fetch: createDiskFetch("tests/fixtures/github", "cache"),
});
const svc = new RepoStatsService(
  new RepoStatsRepo(db),
  async () => new Response(null, { status: 404 }),
  { now: () => now },
  createLogger("silent"),
);
for (const r of REPOS) {
  const s = await svc.compute(gh, r);
  console.log(
    r,
    s && {
      merge: s.newcomerMergeRate,
      sample: s.newcomerPrSample,
      resp: s.medianFirstResponseHours,
      pushed: s.pushedAt,
    },
  );
}
await writeFile(
  "tests/fixtures/github/recorded-at.json",
  JSON.stringify({ at: now.toISOString(), repos: REPOS }, null, 2),
);
// Drop fields the app never reads (nested head/base repos, links) to keep fixtures small.
const DROP = new Set([
  "head",
  "base",
  "_links",
  "repo",
  "reactions",
  "performed_via_github_app",
  "labels_url",
  "milestone",
]);
const prune = (v: unknown): unknown =>
  Array.isArray(v)
    ? v.map(prune)
    : v && typeof v === "object"
      ? Object.fromEntries(
          Object.entries(v)
            .filter(
              ([k]) =>
                (!DROP.has(k) && !k.endsWith("_url")) ||
                k === "html_url" ||
                k === "repository_url" ||
                k === "avatar_url",
            )
            .map(([k, x]) => [k, prune(x)]),
        )
      : v;
for (const f of await readdir("tests/fixtures/github")) {
  if (f === "recorded-at.json") continue;
  const file = `tests/fixtures/github/${f}`;
  const stored = JSON.parse(await readFile(file, "utf8"));
  if (!String(stored.headers["content-type"] ?? "").includes("json")) continue;
  try {
    stored.body = JSON.stringify(prune(JSON.parse(stored.body)));
    await writeFile(file, JSON.stringify(stored));
  } catch {
    // raw text body: keep as is
  }
}
await db.close();
