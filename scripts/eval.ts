/**
 * Briefing accuracy eval (PROOF_PLAN §2): `npm run eval -- --note "what changed"`.
 * Prints hit@3, recall@5 and invented paths for the no-LLM baseline and (with GEMINI_API_KEY or ANTHROPIC_API_KEY) the
 * LLM briefing, then appends the result to docs/EVAL.md.
 */
import { appendFile, readFile } from "node:fs/promises";
import { parseArgs } from "node:util";
import {
  evaluateCase,
  evalMarkdownEntry,
  pickBaseline,
  pickLlm,
  summarise,
  type CaseResult,
  pacedLlm,
  type EvalCase,
} from "../src/eval/run";
import { GitHubClient } from "../src/lib/github/client";
import { createDiskFetch } from "../src/lib/github/diskFetch";
import { createBriefingLlm } from "../src/lib/llm";
import { getConfig } from "../src/lib/config";
import { mean } from "../src/domain/metrics";

const { values } = parseArgs({
  options: {
    note: { type: "string", default: "eval run" },
    limit: { type: "string" },
    "no-append": { type: "boolean", default: false },
  },
});
const cases = JSON.parse(await readFile("eval/cases.json", "utf8")) as EvalCase[];
const subset = values.limit ? cases.slice(0, Number(values.limit)) : cases;
const rawLlm = createBriefingLlm(getConfig());
// Free tiers allow ~15 requests/min; space calls out and wait out 429s (15 s, 30 s, … 4 min) instead of dropping cases.
const llm = rawLlm ? pacedLlm(rawLlm, { minGapMs: 4_500, waitMs: 15_000, retries: 5 }) : undefined;
if (llm) console.log(`LLM: ${llm.model}`);
let network = 0;
const gh = new GitHubClient({
  token: process.env.GITHUB_TOKEN,
  fetch: createDiskFetch("data/raw-eval", "cache", fetch, () => network++, { retries: 6, backoffMs: 60_000 }),
});

const results: CaseResult[] = [];
for (const [i, c] of subset.entries()) {
  try {
    const before = network;
    // Code search allows 10 requests/min; only wait when the previous case hit the network.
    results.push(
      await evaluateCase(gh, c, { llm, codeSearchDelayMs: network > before || i === 0 ? 6500 : 0 }),
    );
  } catch (err) {
    console.error(`skip ${c.issue_url}: ${(err as Error).message}`);
  }
  process.stdout.write(`\r${i + 1}/${subset.length}`);
}
console.log();

const baseline = summarise(results, pickBaseline);
const llmSummary = llm ? summarise(results, pickLlm) : null;
const modelInvented = results.reduce((s, r) => s + r.modelInvented, 0);
let human: number | null = null;
try {
  const scores = JSON.parse(await readFile("eval/human-scores.json", "utf8")) as {
    issue_url: string;
    score: number;
  }[];
  human = mean(scores.map((s) => s.score));
} catch {
  human = null;
}
const entry = evalMarkdownEntry(
  new Date().toISOString().slice(0, 10),
  values.note as string,
  baseline,
  llmSummary,
  modelInvented,
  human,
  llm?.model,
);
console.log(entry);
if (!values["no-append"]) await appendFile("docs/EVAL.md", "\n" + entry);
