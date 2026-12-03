"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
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

const STATUS_LABEL: Record<string, string> = {
  saved: "Saved",
  claimed: "Claimed",
  pr_open: "PR opened",
  merged: "Merged 🎉",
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
      <p role="alert" className="card text-red-700">
        {error}
      </p>
    );
  if (!data) return <p aria-live="polite">Loading your pull requests…</p>;
  const saved = data.saved.filter((s) => showArchived || s.status !== "archived");
  const reminders = data.saved.filter((s) => s.claimReminder);

  return (
    <div className="space-y-8">
      {reminders.map((s) => (
        <p
          key={s.issueUrl}
          role="status"
          className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900 dark:bg-amber-950 dark:text-amber-200"
        >
          You claimed{" "}
          <a className="underline" href={s.issueUrl} target="_blank" rel="noreferrer">
            {s.title}
          </a>{" "}
          {s.claimedAt ? timeAgo(s.claimedAt) : ""} and there is no PR yet. Post a short update on the issue,
          or release your claim so someone else can take it.
        </p>
      ))}

      <section>
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-xl font-semibold">Saved issues</h2>
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={showArchived}
              onChange={(e) => setShowArchived(e.target.checked)}
            />{" "}
            Show archived
          </label>
        </div>
        {saved.length === 0 && (
          <p className="card text-sm">
            Nothing saved yet.{" "}
            <Link href="/issues" className="underline">
              Find an issue
            </Link>
            .
          </p>
        )}
        <ul className="space-y-2">
          {saved.map((s) => (
            <li key={s.issueUrl} className="card flex flex-wrap items-center gap-3">
              <div className="min-w-0 flex-1">
                <p className="text-xs text-zinc-500">
                  {s.repo} · {STATUS_LABEL[s.status]}
                </p>
                <a href={s.issueUrl} target="_blank" rel="noreferrer" className="font-medium hover:underline">
                  {s.title}
                </a>
                {s.prUrl && (
                  <p className="text-xs">
                    <a href={s.prUrl} className="underline" target="_blank" rel="noreferrer">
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
        <h2 className="mb-3 text-xl font-semibold">Your pull requests</h2>
        <div className="grid gap-4 md:grid-cols-2">
          {GROUPS.map(([key, label]) => (
            <div key={key} className="card">
              <h3 className="mb-2 font-semibold">
                {label} ({data.prs[key].length})
              </h3>
              <ul className="space-y-2 text-sm">
                {data.prs[key].map((pr: PrSummary) => (
                  <li key={pr.url}>
                    <a href={pr.url} target="_blank" rel="noreferrer" className="hover:underline">
                      {pr.title}
                    </a>
                    <span className="text-zinc-500">
                      {" "}
                      · {pr.repo} · updated {timeAgo(pr.updatedAt)}
                    </span>
                    {key === "changes_requested" && (
                      <p className="text-xs">
                        {pr.reviewUrl && (
                          <a className="underline" href={pr.reviewUrl} target="_blank" rel="noreferrer">
                            Read the review
                          </a>
                        )}{" "}
                        ·{" "}
                        <Link className="underline" href="/guide#review">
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
        <h2 className="font-semibold">Public profile</h2>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={isPublic} onChange={togglePublic} /> Show my merged PRs at{" "}
          <code>/u/{login}</code>
        </label>
        {isPublic && (
          <Link className="text-sm underline" href={`/u/${login}`}>
            View my public page
          </Link>
        )}
      </section>
    </div>
  );
}
