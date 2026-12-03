import type { AuthorAssociation, GhTimelineEvent } from "../lib/github/types";

const CLAIM_PATTERNS = [
  /\b(i'?d|i would|i'?ll|i will|i want|i wanna|i am|i'm|let me|happy to|would love to|keen to|interested (?:in|to))\b[^.!?\n]{0,40}\b(work|take|pick|tackle|fix|handle|try|contribute|grab)/i,
  /\bcan i\b[^.!?\n]{0,30}\b(work|take|pick|tackle|fix|handle|try|have|get)\b/i,
  /\b(could|may) i\b[^.!?\n]{0,30}\b(work|take|pick|tackle|fix|handle|try|be assigned)\b/i,
  /\b(please )?assign (it |this )?(issue )?(to )?me\b/i,
  /\b(is (this|it) (still )?(available|open|taken))\b/i,
  /\bi('?m| am) (working|on it)\b/i,
  /^\s*\/(assign|take|claim)\b/im,
];

const MAINTAINER: AuthorAssociation[] = ["OWNER", "MEMBER", "COLLABORATOR"];

export function isMaintainer(assoc: AuthorAssociation | undefined): boolean {
  return assoc !== undefined && MAINTAINER.includes(assoc);
}

/** Detects "I'd like to work on this" / "can I take this" style comments (SPEC F2). */
export function isClaimComment(body: string | undefined | null): boolean {
  if (!body) return false;
  const text = body.replace(/^>.*$/gm, "").slice(0, 600);
  return CLAIM_PATTERNS.some((re) => re.test(text));
}

export interface IssueSignals {
  /** Distinct non-maintainer logins that asked to work on the issue. */
  claimants: string[];
  /** A claim comment in the last 14 days. */
  recentClaim: boolean;
  /** An open PR cross-references the issue. */
  linkedOpenPr: string | null;
  lastCommentAt: string | null;
}

export const CLAIM_WINDOW_DAYS = 14;
export const CROWDED_THRESHOLD = 2;

export function analyseTimeline(events: GhTimelineEvent[], now: Date, repo?: string): IssueSignals {
  const claimants = new Set<string>();
  let recentClaim = false;
  let linkedOpenPr: string | null = null;
  let lastCommentAt: string | null = null;
  const cutoff = now.getTime() - CLAIM_WINDOW_DAYS * 86_400_000;

  for (const ev of events) {
    if (ev.event === "commented") {
      if (ev.created_at && (!lastCommentAt || ev.created_at > lastCommentAt)) lastCommentAt = ev.created_at;
      const login = ev.user?.login ?? ev.actor?.login;
      if (
        login &&
        !isMaintainer(ev.author_association) &&
        isClaimComment(ev.body) &&
        !login.endsWith("[bot]")
      ) {
        claimants.add(login);
        if (ev.created_at && new Date(ev.created_at).getTime() >= cutoff) recentClaim = true;
      }
    } else if (ev.event === "cross-referenced") {
      const src = ev.source?.issue;
      const sameRepo = !repo || !src?.repository_url || src.repository_url.endsWith(`/repos/${repo}`);
      if (src?.pull_request && src.state === "open" && sameRepo) linkedOpenPr = src.html_url;
    }
  }
  return { claimants: [...claimants], recentClaim, linkedOpenPr, lastCommentAt };
}

export function isCrowded(signals: Pick<IssueSignals, "claimants">): boolean {
  return signals.claimants.length >= CROWDED_THRESHOLD;
}
