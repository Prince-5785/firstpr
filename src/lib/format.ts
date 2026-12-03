/** "checked 3 min ago" style relative time (SPEC F2). */
export function timeAgo(iso: string | Date, now: Date = new Date()): string {
  const secs = Math.max(0, Math.round((now.getTime() - new Date(iso).getTime()) / 1000));
  if (secs < 60) return "just now";
  const mins = Math.round(secs / 60);
  if (mins < 60) return `${mins} min ago`;
  const hours = Math.round(mins / 60);
  if (hours < 48) return `${hours} h ago`;
  return `${Math.round(hours / 24)} days ago`;
}

export function pct(rate: number | null | undefined): string {
  return rate === null || rate === undefined ? "–" : `${Math.round(rate * 100)}%`;
}

export const HIDDEN_LABELS: Record<string, string> = {
  assigned: "already assigned",
  linked_pr: "already have an open PR",
  inactive: "in repos with no commits for 90 days",
  archived: "in archived repos",
  pr_restricted: "in repos that close outside PRs",
};

export const TAKEN_LABELS: Record<string, string> = {
  assigned: "Just got taken: someone was assigned",
  linked_pr: "Just got taken: a pull request is already open",
  closed: "This issue was closed",
};

/** For values put into email HTML. */
export function escapeHtml(s: string): string {
  return s.replace(
    /[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] as string,
  );
}
