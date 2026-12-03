import type { GitHubClient } from "../lib/github/client";
import type { GhComment, GhIssue } from "../lib/github/types";
import type { BriefingLlm } from "../lib/llm/types";
import { validateBriefing } from "../domain/briefing";
import { hitAtK, mean, recallAtK } from "../domain/metrics";
import { parseIssueUrl } from "../domain/urls";
import { buildBriefingContext } from "../services/briefingContext";

export interface EvalCase {
  issue_url: string;
  base_sha: string;
  expected_files: string[];
  pr_url?: string;
  language?: string;
}

export interface CaseResult {
  issueUrl: string;
  expected: string[];
  baseline: string[];
  llm: string[] | null;
  /** Paths the model proposed that don't exist at base_sha (removed before reaching the user). */
  modelInvented: number;
  /** Paths shown to the user that don't exist: must always be 0. */
  shownInvented: number;
}

export interface ModeSummary {
  cases: number;
  hitAt3: number | null;
  recallAt5: number | null;
  invented: number;
}

export async function evaluateCase(gh: GitHubClient, c: EvalCase, opts: { llm?: BriefingLlm; codeSearchDelayMs?: number } = {}): Promise<CaseResult> {
  const ref = parseIssueUrl(c.issue_url);
  if (!ref) throw new Error(`Bad issue URL in eval set: ${c.issue_url}`);
  const issue = await gh.get<GhIssue>(`/repos/${ref.fullName}/issues/${ref.number}`);
  // The fix PR's base SHA is the repo as it was before the fix (no leaked paths).
  const ctx = await buildBriefingContext(gh, ref.fullName, { title: issue.title, body: issue.body ?? "" }, { ref: c.base_sha, codeSearchDelayMs: opts.codeSearchDelayMs });
  const baseline = ctx.candidates.map((x) => x.path);
  let llm: string[] | null = null;
  let modelInvented = 0;
  let shownInvented = 0;
  if (opts.llm) {
    const comments = (await gh.getOrNull<GhComment[]>(`/repos/${ref.fullName}/issues/${ref.number}/comments?per_page=30`)) ?? [];
    // Drop comments that mention the fix PR so the answer does not leak into the prompt.
    const raw = await opts.llm.generate({
      repo: ref.fullName,
      issue: {
        title: issue.title,
        body: issue.body ?? "",
        url: ref.url,
        labels: issue.labels.map((l) => (typeof l === "string" ? l : l.name)),
        comments: comments.filter((cm) => !(c.pr_url && cm.body?.includes(c.pr_url))).map((cm) => ({ author: cm.user?.login ?? "unknown", body: cm.body ?? "" })),
      },
      readme: ctx.readme,
      contributing: ctx.contributing,
      treePaths: ctx.treePaths,
      candidates: ctx.candidates.map((x) => ({ path: x.path, reasons: x.reasons, snippet: ctx.snippets.get(x.path) ?? null })),
    });
    const v = validateBriefing(raw, ctx.treeSet);
    llm = v.likely_files.map((f) => f.path);
    modelInvented = v.dropped_paths.length;
    shownInvented = llm.filter((p) => !ctx.treeSet.has(p)).length;
  }
  return { issueUrl: ref.url, expected: c.expected_files, baseline, llm, modelInvented, shownInvented };
}

export function summarise(results: CaseResult[], pick: (r: CaseResult) => string[] | null): ModeSummary {
  const rows = results.map((r) => ({ r, p: pick(r) })).filter((x): x is { r: CaseResult; p: string[] } => x.p !== null);
  return {
    cases: rows.length,
    hitAt3: mean(rows.map(({ r, p }) => (hitAtK(p, r.expected, 3) ? 1 : 0))),
    recallAt5: mean(rows.map(({ r, p }) => recallAtK(p, r.expected, 5))),
    invented: rows.reduce((s, { r }) => s + (pick === pickLlm ? r.shownInvented : 0), 0),
  };
}

export const pickBaseline = (r: CaseResult) => r.baseline;
export const pickLlm = (r: CaseResult) => r.llm;

const pct = (x: number | null) => (x === null ? "–" : `${Math.round(x * 100)}%`);

export function evalMarkdownEntry(date: string, note: string, baseline: ModeSummary, llm: ModeSummary | null, modelInvented: number, human: number | null, llmModel?: string): string {
  const lines = [
    `## ${date}: ${note}`,
    "",
    "| Mode | Cases | hit@3 | recall@5 | invented paths shown |",
    "|---|---|---|---|---|",
    `| Baseline (keywords → code search → tree match, no LLM) | ${baseline.cases} | ${pct(baseline.hitAt3)} | ${pct(baseline.recallAt5)} | 0 |`,
  ];
  if (llm) lines.push(`| LLM briefing (${llmModel ?? "validated"}) | ${llm.cases} | ${pct(llm.hitAt3)} | ${pct(llm.recallAt5)} | ${llm.invented} |`);
  else lines.push("| LLM briefing | not run (no LLM key set) | | | |");
  if (llm) lines.push("", `The model proposed ${modelInvented} paths that do not exist at the base commit; validation removed all of them.`);
  if (human !== null) lines.push("", `Human score (summary + plan, rubric in docs/EVAL_RUBRIC.md): ${human.toFixed(2)} / 5`);
  return lines.join("\n") + "\n";
}

/**
 * Wraps an LLM for batch runs: at most one call per `minGapMs`, and a rate-limited call waits
 * `waitMs`, then twice that, and so on (exponential backoff), up to `retries` times. Free tiers (Gemini) cap requests per minute; the app itself fails fast.
 */
export function pacedLlm(
  llm: BriefingLlm,
  opts: { minGapMs: number; waitMs: number; retries: number },
  sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms)),
): BriefingLlm {
  let last = 0;
  return {
    model: llm.model,
    async generate(input) {
      for (let attempt = 0; ; attempt++) {
        const gap = last + opts.minGapMs - Date.now();
        if (gap > 0) await sleep(gap);
        last = Date.now();
        try {
          return await llm.generate(input);
        } catch (err) {
          if ((err as { code?: string }).code !== "rate_limited" || attempt >= opts.retries) throw err;
          await sleep(opts.waitMs * 2 ** attempt);
        }
      }
    },
  };
}
