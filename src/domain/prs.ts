export type PrGroup = "waiting" | "changes_requested" | "merged" | "closed";

export interface PrSummary {
  url: string;
  repo: string;
  number: number;
  title: string;
  state: "open" | "closed";
  mergedAt: string | null;
  updatedAt: string;
  body: string;
  /** Latest review state per reviewer, only for open PRs. */
  reviewStates?: string[];
  reviewUrl?: string | null;
}

/** Waiting for review · Changes requested · Merged · Closed (SPEC F6). */
export function groupOf(pr: PrSummary): PrGroup {
  if (pr.mergedAt) return "merged";
  if (pr.state === "closed") return "closed";
  if (pr.reviewStates?.includes("CHANGES_REQUESTED")) return "changes_requested";
  return "waiting";
}

export function groupPrs(prs: PrSummary[]): Record<PrGroup, PrSummary[]> {
  const out: Record<PrGroup, PrSummary[]> = { waiting: [], changes_requested: [], merged: [], closed: [] };
  for (const pr of prs) out[groupOf(pr)].push(pr);
  return out;
}

/** Latest state per reviewer, ignoring plain comments. */
export function latestReviewStates(reviews: { user: { login: string } | null; state: string }[]): string[] {
  const byUser = new Map<string, string>();
  for (const r of reviews) {
    if (!r.user || r.state === "COMMENTED" || r.state === "PENDING") continue;
    byUser.set(r.user.login, r.state);
  }
  return [...byUser.values()];
}

/** Does this PR reference the issue (closing keyword, #n, or full URL)? */
export function prReferencesIssue(
  pr: Pick<PrSummary, "repo" | "body" | "title">,
  issueRepo: string,
  issueNumber: number,
): boolean {
  const text = `${pr.title}\n${pr.body}`;
  const url = `github.com/${issueRepo}/issues/${issueNumber}`;
  if (text.toLowerCase().includes(url.toLowerCase())) return true;
  if (text.includes(`${issueRepo}#${issueNumber}`)) return true;
  if (pr.repo.toLowerCase() !== issueRepo.toLowerCase()) return false;
  return new RegExp(`(^|[^\\w/])#${issueNumber}(?!\\d)`).test(text);
}

export const CLAIM_REMINDER_DAYS = 7;

export function needsClaimReminder(status: string, claimedAt: Date | null, now: Date): boolean {
  return (
    status === "claimed" &&
    claimedAt !== null &&
    now.getTime() - claimedAt.getTime() >= CLAIM_REMINDER_DAYS * 86_400_000
  );
}
