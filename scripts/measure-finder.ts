/**
 * Times the finder with a cold cache (first search: GitHub search + stats for up to 20 repos) and warm.
 *   GITHUB_TOKEN=$(gh auth token) npx tsx scripts/measure-finder.ts [Language]
 * Uses an in-memory database, so nothing is cached between runs.
 */
import path from "node:path";
import { createContainer } from "../src/container";
import { getConfig } from "../src/lib/config";
import { createPgliteDb } from "../src/lib/db/pglite";
import { migrate } from "../src/lib/db/migrate";
import { createLogger } from "../src/lib/logger";
import { GitHubClient, EtagCache } from "../src/lib/github/client";
import { systemClock } from "../src/lib/async";
import { disabledMailer } from "../src/lib/mailer";
import { finderQuerySchema } from "../src/services/finder";

const lang = process.argv[2] ?? "TypeScript";
const db = await createPgliteDb();
await migrate(db, path.resolve(import.meta.dirname, "../migrations"));
const etagCache = new EtagCache();
// Counts GitHub calls per route shape and their time, per run.
const calls = new Map<string, { n: number; ms: number }>();
const countingFetch: typeof fetch = async (input, init) => {
  const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
  const key = url.pathname.replace(/\/repos\/[^/]+\/[^/]+/, "/repos/:r").replace(/\/\d+/g, "/:n");
  const t0 = performance.now();
  try {
    return await fetch(input, init);
  } finally {
    const e = calls.get(key) ?? { n: 0, ms: 0 };
    e.n++;
    e.ms += performance.now() - t0;
    calls.set(key, e);
  }
};
const c = createContainer({
  db,
  config: getConfig(),
  logger: createLogger("warn"),
  github: (t) => new GitHubClient({ token: t ?? process.env.GITHUB_TOKEN, etagCache, fetch: countingFetch }),
  llm: { model: "none", generate: async () => Promise.reject(new Error("unused")) },
  mailer: disabledMailer,
  httpFetch: fetch,
  clock: systemClock,
  sessionUserId: async () => null,
});
const { user } = await c.repos.users.upsertFromGithub({
  githubId: "1",
  login: "measure",
  avatarUrl: null,
  email: null,
  accessTokenEnc: "unused",
});
const gh = new GitHubClient({ token: process.env.GITHUB_TOKEN, etagCache, fetch: countingFetch });
// What a browser does: a fast first answer, then the full one. Run twice: cold cache, then warm.
for (const [run, phase] of [
  ["cold fast (first cards)", "fast"],
  ["cold full", "full"],
  ["warm fast", "fast"],
  ["warm full", "full"],
] as const) {
  calls.clear();
  const t0 = performance.now();
  const r = await c.services.finder.find(
    { ...user, languages: [lang] },
    gh,
    finderQuerySchema.parse({ tab: "all", lang, phase }),
  );
  console.log(
    `${run}: ${Math.round(performance.now() - t0)} ms, ${r.issues.length} issues, ${r.pendingRepos.length} repos still computing, ${r.issues.filter((i) => !i.checkedAt).length} unchecked`,
  );
  for (const [k, v] of [...calls].sort((a, b) => b[1].ms - a[1].ms).slice(0, 6))
    console.log(`  ${v.n} × ${k}  (${Math.round(v.ms)} ms total)`);
}
await db.close();
