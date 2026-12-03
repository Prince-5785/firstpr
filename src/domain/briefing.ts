import { z } from "zod";

/** Fixed JSON output schema the LLM must follow (SPEC F5 step 3). */
export const LlmBriefingSchema = z.object({
  summary: z.string(),
  likely_files: z.array(z.object({ path: z.string(), why: z.string() })),
  setup_steps: z.array(z.string()),
  plan: z.array(z.string()),
  questions_to_ask_maintainer: z.array(z.string()),
  claim_comment_draft: z.string(),
});
export type LlmBriefing = z.infer<typeof LlmBriefingSchema>;

export interface ValidatedBriefing extends LlmBriefing {
  /** False when no suggested path existed in the tree: the UI says "couldn't find the files confidently". */
  files_confident: boolean;
  dropped_paths: string[];
}

const STOP = new Set(
  "this that with from have when what which there their should would could about after before into only also need make like just some more than then them they will your issue error file files code using used does doesn't dont work works working the and for are not but can".split(
    " ",
  ),
);

const BINARY_EXT =
  /\.(png|jpe?g|gif|svg|ico|webp|woff2?|ttf|eot|pdf|zip|gz|tgz|jar|exe|dll|so|dylib|bin|lock|min\.js|map|snap)$/i;
const IGNORED_DIR = /(^|\/)(node_modules|dist|build|vendor|\.git|\.next|coverage|target|__pycache__)\//;
const TEST_PATH =
  /(^|\/)(tests?|__tests__|spec|specs|testdata|fixtures?)\/|[._-](test|spec)\.[a-z]+$|_test\.go$|^test_.*\.py$|\/test_[^/]*\.py$/i;

export function isTestPath(path: string): boolean {
  return TEST_PATH.test(path);
}

/** Agent instructions and project-status notes: they mention every topic, so they match most issues. */
const AGENT_OR_STATUS_DOC =
  /(^|\/)((claude|agents|gemini|status|roadmap|changelog|todo)([_-][a-z]+)*\.md|\.cursorrules|copilot-instructions\.md)$/i;

export function isAgentOrStatusDoc(path: string): boolean {
  return AGENT_OR_STATUS_DOC.test(path);
}

export function isSearchablePath(path: string): boolean {
  return !BINARY_EXT.test(path) && !IGNORED_DIR.test(path);
}

/** Keywords for code search (SPEC F5 step 2): identifiers, error messages, file names. Most specific first. */
export function extractKeywords(title: string, body: string, limit = 8): string[] {
  const text = `${title}\n${body ?? ""}`.replace(/https?:\/\/\S+/g, " ");
  const found: string[] = [];
  const push = (k: string) => {
    // Drop markdown escapes and `file.py:95` line suffixes so paths still match the tree.
    const t = k
      .replace(/\\/g, "")
      .trim()
      .replace(/:\d+(:\d+)?$/, "")
      .replace(/^[.(]+|[.,:;()]+$/g, "");
    if (t.length < 3 || t.length > 80 || STOP.has(t.toLowerCase())) return;
    if (!found.some((f) => f.toLowerCase() === t.toLowerCase())) found.push(t);
  };
  for (const m of text.matchAll(/`([^`\n]{3,80})`/g)) {
    const inner = (m[1] as string).trim();
    if (!/\s/.test(inner) || inner.length <= 40) push(inner.split(/[\s(]/)[0] as string);
  }
  for (const m of text.matchAll(/(?:^|[\s"'(])((?:[\w.-]+\/)*[\w-]+\.[a-z]{1,6})\b/gi)) {
    const f = m[1] as string;
    if (!/^\d/.test(f) && !/^(e\.g|i\.e|etc)\./i.test(f)) push(f);
  }
  for (const m of text.matchAll(/["']([A-Z][^"'\n]{8,70})["']/g)) push(m[1] as string);
  for (const m of text.matchAll(
    /\b([a-z]+[A-Z][A-Za-z0-9]+|[A-Z][a-z0-9]+[A-Z][A-Za-z0-9]+|[a-z0-9]+_[a-z0-9_]+)\b/g,
  ))
    push(m[1] as string);
  for (const m of text.matchAll(/\b([a-z][a-z-]{4,})\b/gi)) {
    if (found.length >= limit * 2) break;
    const w = m[1] as string;
    if (!STOP.has(w.toLowerCase()) && /[a-z]/.test(w)) push(w.toLowerCase());
  }
  return found.slice(0, limit);
}

export interface Candidate {
  path: string;
  score: number;
  reasons: string[];
}

function basenameNoExt(path: string): string {
  const base = path.split("/").pop() ?? path;
  return base.replace(/\.[^.]+$/, "").toLowerCase();
}

/** File name of the code a test file covers (foo.test.ts → foo.ts, test_x.py → x.py), or null. */
export function sourceNameForTest(path: string): string | null {
  const file = path.split("/").pop() ?? "";
  const src = file
    .replace(/[._-](test|spec)(\.[a-z]+)$/i, "$2")
    .replace(/_test\.go$/, ".go")
    .replace(/^test_(.+\.py)$/, "$1")
    .replace(/^Test(\w+\.(java|py|kt))$/, "$1")
    .replace(/^(\w+)Tests?(\.(java|kt|cs))$/, "$1$2");
  return src === file ? null : src;
}

/** Candidate files from tree path matches and code search hits, best first (SPEC F5 step 2). */
export function rankCandidates(
  treePaths: string[],
  keywords: string[],
  codeHits: Map<string, string[]>,
  /** path → files it was changed together with in past merged commits. */
  coChanged: Map<string, string[]> = new Map(),
): Candidate[] {
  const scores = new Map<string, Candidate>();
  const bump = (path: string, pts: number, reason: string) => {
    const c = scores.get(path) ?? { path, score: 0, reasons: [] };
    c.score += pts;
    if (!c.reasons.includes(reason)) c.reasons.push(reason);
    scores.set(path, c);
  };
  const kws = keywords.map((k) => k.toLowerCase());
  for (const path of treePaths) {
    if (!isSearchablePath(path)) continue;
    const lower = path.toLowerCase();
    const base = basenameNoExt(path);
    for (const k of kws) {
      const kBase = k.includes("/") || k.includes(".") ? basenameNoExt(k) : k;
      // A path or file name written in the issue is the strongest signal we have.
      if (k.includes("/") && (lower === k || lower.endsWith(`/${k}`)))
        bump(path, 20, `mentioned in the issue: "${k}"`);
      else if (k.includes("/") && lower.endsWith(k)) bump(path, 8, `path matches "${k}"`);
      else if (/\.[a-z0-9]{1,6}$/.test(k) && lower.split("/").pop() === k)
        bump(path, 10, `file "${k}" named in the issue`);
      else if (kBase.length >= 3 && base === kBase) bump(path, 5, `file named "${kBase}"`);
      else if (kBase.length >= 4 && base.includes(kBase.replace(/[^a-z0-9]/g, "")))
        bump(path, 2, `name contains "${kBase}"`);
    }
  }
  for (const [path, kwHits] of codeHits) {
    if (!isSearchablePath(path)) continue;
    for (const k of kwHits) bump(path, 4, `code mentions "${k}"`);
  }
  for (const [path, withFiles] of coChanged) {
    if (!isSearchablePath(path)) continue;
    for (const w of withFiles) bump(path, 2, `changed together with ${w}`);
  }
  // Issues often name a test; the fix is usually in the file it tests (foo.test.ts → foo.ts).
  for (const c of [...scores.values()]) {
    const name = isTestPath(c.path) ? sourceNameForTest(c.path) : null;
    if (!name) continue;
    for (const src of treePaths)
      if (src.split("/").pop() === name && !isTestPath(src))
        bump(src, Math.max(1, c.score - 1), `tested by ${c.path}`);
  }
  for (const c of scores.values()) {
    if (isTestPath(c.path)) c.score -= 1;
    // Halved, not removed: sometimes the fix is in these files, and then the issue usually names them.
    if (
      isAgentOrStatusDoc(c.path) &&
      !c.reasons.some((r) => r.startsWith("mentioned") || r.startsWith("file "))
    )
      c.score = Math.floor(c.score / 2);
  }
  return [...scores.values()].sort(
    (a, b) => b.score - a.score || a.path.length - b.path.length || a.path.localeCompare(b.path),
  );
}

const FENCE = /```[\s\S]*?```/g;

function stripCode(s: string): string {
  return s.replace(FENCE, "").replace(/\s+\n/g, "\n").trim();
}

/**
 * Validates LLM output (SPEC F5 step 4): drop paths not in the real tree, keep the plan free of
 * code blocks, and make sure the claim comment asks a real question.
 */
export function validateBriefing(raw: LlmBriefing, treePaths: Set<string>): ValidatedBriefing {
  const dropped: string[] = [];
  const seen = new Set<string>();
  const likely = raw.likely_files
    .map((f) => ({ path: f.path.trim().replace(/^\.?\//, ""), why: f.why.trim() }))
    .filter((f) => {
      if (!treePaths.has(f.path)) {
        dropped.push(f.path);
        return false;
      }
      if (seen.has(f.path)) return false;
      seen.add(f.path);
      return true;
    })
    .slice(0, 8);

  const questions = raw.questions_to_ask_maintainer
    .map((q) => q.trim())
    .filter(Boolean)
    .slice(0, 5);
  let claim = stripCode(raw.claim_comment_draft);
  const onlyAsks = /^\W*(hi|hello|hey)?\W*(can|could|may) i (work on|take|have) (this|it)\W*$/i.test(claim);
  if (!claim.includes("?") || onlyAsks) {
    const q = questions[0] ?? "Is the expected behaviour described above still what you want?";
    claim = `${onlyAsks ? "" : claim + "\n\n"}${q.endsWith("?") ? q : q + "?"}`.trim();
  }

  return {
    summary: stripCode(raw.summary),
    likely_files: likely,
    setup_steps: raw.setup_steps
      .map((s) => s.trim())
      .filter(Boolean)
      .slice(0, 10),
    plan: raw.plan.map(stripCode).filter(Boolean).slice(0, 10),
    questions_to_ask_maintainer: questions,
    claim_comment_draft: claim,
    files_confident: likely.length > 0,
    dropped_paths: dropped,
  };
}
