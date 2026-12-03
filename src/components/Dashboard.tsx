"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { Bookmark, GitPullRequest } from "lucide-react";
import { timeAgo } from "@/lib/format";
import type { PrGroup, PrSummary } from "@/domain/prs";
import type { Dashboard as DashboardData, SavedIssueView } from "@/services/tracker";
import { api } from "./api";

const GROUPS: [PrGroup, string][] = [
  ["waiting", "Waiting for review"],
  ["changes_requested", "Changes requested"],
  ["merged", "Merged"],
  ["closed", "Closed"],
];

const STATUS_TONE: Record<string, string> = {
  saved: "bg-surface-2 text-body",
  claimed: "bg-amber-100 text-amber-900 dark:bg-amber-400/15 dark:text-amber-200",
  pr_open: "bg-brand-weak text-brand-ink",
  merged: "bg-emerald-100 text-emerald-800 dark:bg-emerald-400/15 dark:text-emerald-200",
  closed: "bg-red-100 text-red-800 dark:bg-red-400/15 dark:text-red-200",
  archived: "bg-surface-2 text-muted",
};

const STATUS_LABEL: Record<string, string> = {
  saved: "Saved",
  claimed: "Claimed",
  pr_open: "PR opened",
  merged: "Merged",
  closed: "Closed",
  archived: "Archived",
};

export function Dashboard({ publicProfile, login }: { publicProfile: boolean; login: string }) {
  const [data, setData] = useState<DashboardData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [showArchived, setShowArchived] = useState(false);
  const [isPublic, setIsPublic] = useState(publicProfile);

  const load = useCallback(
    () => api<DashboardData>("/api/me/prs").then(setData, (e: Error) => setError(e.message)),
    [],
  );
  useEffect(() => {
    void load();
  }, [load]);

  async function setStatus(s: SavedIssueView, status: string) {
    await api("/api/me/saved", { method: "PATCH", body: { issueUrl: s.issueUrl, status } }).catch(
      (e: Error) => setError(e.message),
    );
    await load();
  }
  async function remove(s: SavedIssueView) {
    await api("/api/me/saved", { method: "DELETE", body: { issueUrl: s.issueUrl } }).catch((e: Error) =>
      setError(e.message),
    );
    await load();
  }
  async function togglePublic() {
    const next = !isPublic;
    await api("/api/me/profile", { method: "PATCH", body: { publicProfile: next } });
    setIsPublic(next);
  }

  if (error)
    return (
      <p role="alert" className="card text-red-700 dark:text-red-300">
        {error}
      </p>
    );
  if (!data)
    return (
      <div aria-live="polite" className="space-y-3">
        <p className="kicker">Loading your pull requests…</p>
        {[0, 1, 2].map((i) => (
          <div key={i} className="skeleton h-20" />
        ))}
      </div>
    );
  const saved = data.saved.filter((s) => showArchived || s.status !== "archived");
  const reminders = data.saved.filter((s) => s.claimReminder);

  return (
    <div className="space-y-8">
      {reminders.map((s) => (
        <p
          key={s.issueUrl}
          role="status"
          className="rounded-card border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900 dark:border-amber-400/30 dark:bg-amber-400/10 dark:text-amber-200"
        >
          You claimed{" "}
          <a className="font-medium underline" href={s.issueUrl} target="_blank" rel="noreferrer">
            {s.title}
          </a>{" "}
          {s.claimedAt ? timeAgo(s.claimedAt) : ""} and there is no PR yet. Post a short update on the issue,
          or release your claim so someone else can take it.
        </p>
      ))}

      <section>
        <div className="mb-3 flex items-center justify-between">
          <h2 className="kicker">Saved issues</h2>
          <label className="flex items-center gap-2 text-sm text-body">
            <input
              type="checkbox"
              className="accent-brand"
              checked={showArchived}
              onChange={(e) => setShowArchived(e.target.checked)}
            />{" "}
            Show archived
          </label>
        </div>
        {saved.length === 0 && (
          <div className="card flex flex-col items-center gap-2 py-10 text-center text-sm text-muted">
            <Bookmark aria-hidden className="size-6 text-brand" />
            <p>Nothing saved yet.</p>
            <Link href="/issues" className="font-medium text-brand-ink underline">
              Find an issue
            </Link>
          </div>
        )}
        <ul className="space-y-2">
          {saved.map((s) => (
            <li key={s.issueUrl} className="card flex flex-wrap items-center gap-3">
              <div className="min-w-0 flex-1">
                <p className="flex flex-wrap items-center gap-2 font-mono text-xs text-muted">
                  {s.repo}
                  <span className={`badge font-sans ${STATUS_TONE[s.status] ?? ""}`}>
                    {STATUS_LABEL[s.status]}
                  </span>
                </p>
                <a
                  href={s.issueUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="mt-1 block font-medium text-ink hover:text-brand-ink hover:underline"
                >
                  {s.title}
                </a>
                {s.prUrl && (
                  <p className="text-xs">
                    <a href={s.prUrl} className="text-brand-ink underline" target="_blank" rel="noreferrer">
                      Your PR
                    </a>
                  </p>
                )}
              </div>
              <Link className="btn-ghost" href={`/brief?url=${encodeURIComponent(s.issueUrl)}`}>
                Brief
              </Link>
              {s.status === "saved" && (
                <button
                  className="btn-ghost"
                  onClick={() => setStatus(s, "claimed")}
                  title="Tick this after you commented on the issue to claim it"
                >
                  I commented to claim it
                </button>
              )}
              {s.status === "claimed" && (
                <button className="btn-ghost" onClick={() => setStatus(s, "saved")}>
                  Release claim
                </button>
              )}
              {s.status !== "archived" ? (
                <button className="btn-ghost" onClick={() => setStatus(s, "archived")}>
                  Archive
                </button>
              ) : (
                <button className="btn-ghost" onClick={() => remove(s)}>
                  Delete
                </button>
              )}
            </li>
          ))}
        </ul>
      </section>

      <section>
        <h2 className="kicker mb-3">Your pull requests</h2>
        <div className="grid gap-4 md:grid-cols-2">
          {GROUPS.map(([key, label]) => (
            <div key={key} className="card">
              <h3 className="mb-3 flex items-center justify-between font-mono text-xs font-medium tracking-[0.12em] text-muted uppercase">
                {label}
                <span className="text-sm text-ink tabular-nums">({data.prs[key].length})</span>
              </h3>
              {data.prs[key].length === 0 && (
                <p className="flex items-center gap-2 text-sm text-muted">
                  <GitPullRequest aria-hidden className="size-4" /> None yet.
                </p>
              )}
              <ul className="space-y-3 text-sm">
                {data.prs[key].map((pr: PrSummary) => (
                  <li key={pr.url}>
                    <a
                      href={pr.url}
                      target="_blank"
                      rel="noreferrer"
                      className="font-medium text-ink hover:text-brand-ink hover:underline"
                    >
                      {pr.title}
                    </a>
                    <span className="text-muted tabular-nums">
                      {" "}
                      · {pr.repo} · updated {timeAgo(pr.updatedAt)}
                    </span>
                    {key === "changes_requested" && (
                      <p className="text-xs">
                        {pr.reviewUrl && (
                          <a
                            className="text-brand-ink underline"
                            href={pr.reviewUrl}
                            target="_blank"
                            rel="noreferrer"
                          >
                            Read the review
                          </a>
                        )}{" "}
                        ·{" "}
                        <Link className="text-brand-ink underline" href="/guide#review">
                          How to respond to review comments
                        </Link>
                      </p>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </section>

      <section className="card space-y-2">
        <h2 className="kicker">Public profile</h2>
        <label className="flex items-center gap-2 text-sm text-body">
          <input type="checkbox" className="accent-brand" checked={isPublic} onChange={togglePublic} /> Show
          my merged PRs at <code>/u/{login}</code>
        </label>
        {isPublic && (
          <Link className="text-sm text-brand-ink underline" href={`/u/${login}`}>
            View my public page
          </Link>
        )}
      </section>
    </div>
  );
}
