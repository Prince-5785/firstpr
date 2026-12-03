"use client";

import { ArrowUpRight, Check, CircleAlert, Flame, Star } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { TAKEN_LABELS, timeAgo } from "@/lib/format";
import type { IssueCard as Card } from "@/services/finder";
import type { IssueStatus } from "@/services/issueSignals";
import { api } from "./api";
import { ScoreBreakdown } from "./ScoreBreakdown";

const difficultyTone = {
  easy: "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300",
  medium: "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300",
  hard: "bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-300",
};

export function IssueCard({ card, onTaken }: { card: Card; onTaken: (url: string) => void }) {
  // A live re-check overrides the list's value; the list's value updates when the full list arrives.
  const [liveCheckedAt, setCheckedAt] = useState<string | null>(null);
  const checkedAt = liveCheckedAt ?? card.checkedAt;
  const [taken, setTaken] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [, owner, repo, , num] = new URL(card.url).pathname.split("/");

  function markTaken(reason: string | null) {
    setTaken(TAKEN_LABELS[reason ?? ""] ?? "Just got taken");
    setTimeout(() => onTaken(card.url), 4000);
  }

  /** Live re-check when a card is opened (SPEC F2). */
  async function recheck() {
    try {
      const s = await api<IssueStatus>(`/api/issue-status/${owner}/${repo}/${num}`);
      setCheckedAt(s.checkedAt);
      if (!s.available) markTaken(s.reason);
    } catch (e) {
      setError((e as Error).message);
    }
  }

  async function save() {
    setBusy(true);
    setError(null);
    try {
      const r = await api<{ saved: boolean; status: IssueStatus }>("/api/me/saved", {
        method: "POST",
        body: { issueUrl: card.url },
      });
      setCheckedAt(r.status.checkedAt);
      if (r.saved) setSaved(true);
      else markTaken(r.status.reason);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <article className={`card space-y-4 ${taken ? "opacity-60" : ""}`} aria-label={card.title}>
      {taken && (
        <p
          role="status"
          className="rounded-control bg-red-50 p-2 text-sm font-medium text-red-700 dark:bg-red-950 dark:text-red-300"
        >
          {taken}
        </p>
      )}
      <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_18rem]">
        <div className="min-w-0 sm:col-start-1 sm:row-start-1">
          <p className="kicker kicker-dot flex-wrap normal-case tracking-wide">
            <span className="break-all">{card.repo}</span>
            {card.stars !== null && (
              <span className="inline-flex items-center gap-1 tabular-nums">
                <Star className="size-3" aria-hidden="true" /> {card.stars.toLocaleString()}
              </span>
            )}
            <span className="tabular-nums">#{card.number}</span>
          </p>
          <h2 className="mt-1.5 text-lg leading-snug font-semibold wrap-anywhere [word-break:break-word] text-ink">
            {card.title}
          </h2>
        </div>
        <ScoreBreakdown
          score={card.score}
          parts={card.scoreParts}
          toggleClassName="sm:col-start-2 sm:row-start-1"
          panelClassName="sm:col-span-2"
        />
      </div>

      <div className="flex flex-wrap gap-1.5">
        <span
          className={`badge ${difficultyTone[card.difficulty.level]}`}
          title={card.difficulty.reasons.join(", ")}
        >
          {card.difficulty.level}: {card.difficulty.reasons.slice(0, 2).join(", ")}
        </span>
        {card.labels.slice(0, 4).map((l) => (
          <span key={l} className="badge bg-surface-2 text-body">
            {l}
          </span>
        ))}
        {card.competition.crowded && (
          <span className="badge bg-orange-100 text-orange-800 dark:bg-orange-950 dark:text-orange-300">
            <Flame className="size-3" aria-hidden="true" /> crowded: {card.competition.claimants} people asked
          </span>
        )}
        {!card.competition.crowded && card.competition.claimants === 1 && (
          <span className="badge bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300">
            1 person asked
          </span>
        )}
        {card.demoted && (
          <span className="badge bg-surface-2 text-body" title="3+ FirstPR users saved this issue this week">
            popular on FirstPR
          </span>
        )}
        {card.noLicense && (
          <span
            className="badge bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-300"
            title="Contributions to unlicensed repos are legally unclear"
          >
            No license
          </span>
        )}
        {card.license && <span className="badge bg-surface-2 text-muted">{card.license}</span>}
        {card.assignmentRequired && (
          <span className="badge bg-brand-weak text-brand-ink">Get assigned before opening a PR</span>
        )}
      </div>

      {card.aiPolicy && (
        <p className="rounded-control bg-brand-weak p-2 text-xs text-brand-ink">
          <strong>AI policy:</strong> {card.aiPolicy}
        </p>
      )}

      <p className="font-mono text-[0.7rem] text-muted">
        Opened {timeAgo(card.createdAt)} · last activity {timeAgo(card.lastActivityAt)} · {card.comments}{" "}
        {card.comments === 1 ? "comment" : "comments"} ·{" "}
        {checkedAt ? `checked ${timeAgo(checkedAt)}` : "checking for claims…"}
      </p>

      {error && (
        <p role="alert" className="flex items-start gap-1.5 text-xs text-red-700 dark:text-red-300">
          <CircleAlert className="mt-px size-3.5 shrink-0" aria-hidden="true" />
          <span>{error}</span>
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <Link href={`/brief?url=${encodeURIComponent(card.url)}`} className="btn-primary">
          Brief me
        </Link>
        <button className="btn-ghost" onClick={save} disabled={busy || saved || Boolean(taken)}>
          {saved ? (
            <>
              <Check className="size-4" aria-hidden="true" /> Saved
            </>
          ) : (
            "Save"
          )}
        </button>
        <a className="btn-ghost" href={card.url} target="_blank" rel="noreferrer" onClick={recheck}>
          Open on GitHub <ArrowUpRight className="size-4" aria-hidden="true" />
        </a>
      </div>
    </article>
  );
}
