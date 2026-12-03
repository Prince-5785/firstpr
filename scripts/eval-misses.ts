/** Debug aid for the eval: prints each miss with expected files, top-5 suggestions and keywords (cached data only). */
import { readFile } from "node:fs/promises";
import { evaluateCase, type EvalCase } from "../src/eval/run";
import { GitHubClient } from "../src/lib/github/client";
import { createDiskFetch } from "../src/lib/github/diskFetch";
import { hitAtK } from "../src/domain/metrics";

const cases = JSON.parse(await readFile("eval/cases.json", "utf8")) as EvalCase[];
const gh = new GitHubClient({
  token: process.env.GITHUB_TOKEN,
  fetch: createDiskFetch("data/raw-eval", "cache", fetch, () => {}, { retries: 6, backoffMs: 60_000 }),
});
let hits = 0;
for (const c of cases) {
  const r = await evaluateCase(gh, c, { codeSearchDelayMs: 0 }).catch(
    (e: Error) => (console.log("ERR", c.issue_url, e.message), null),
  );
  if (!r) continue;
  if (hitAtK(r.baseline, r.expected, 3)) {
    hits++;
    continue;
  }
  console.log(
    `\nMISS ${r.issueUrl}\n  expected: ${r.expected.join(", ")}\n  top5:     ${r.baseline.slice(0, 5).join(", ") || "(none)"}`,
  );
}
console.log(`\nhit@3 ${hits}/${cases.length}`);
