"use client";

import Link from "next/link";
import { useState } from "react";
import { TAKEN_LABELS, timeAgo } from "@/lib/format";
import type { IssueCard as Card } from "@/services/finder";
import type { IssueStatus } from "@/services/issueSignals";
import { api } from "./api";
import { ScoreBreakdown } from "./ScoreBreakdown";

const difficultyTone = {
  easy: "bg-sky-100 text-sky-800",
  medium: "bg-violet-100 text-violet-800",
  hard: "bg-rose-100 text-rose-800",
};

export function IssueCard({ card, onTaken }: { card: Card; onTaken: (url: string) => void }) {
  const [checkedAt, setCheckedAt] = useState(card.checkedAt);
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
    <article className={`card space-y-3 ${taken ? "opacity-60" : ""}`} aria-label={card.title}>
      {taken && (
        <p
          role="status"
          className="rounded-lg bg-red-50 p-2 text-sm font-medium text-red-700 dark:bg-red-950 dark:text-red-300"
        >
          {taken}
        </p>
      )}
      <div className="flex flex-wrap items-start gap-3">
        <div className="min-w-0 flex-1">
          <p className="text-xs text-zinc-500">
            {card.repo}
            {card.stars !== null && ` · ★ ${card.stars.toLocaleString()}`} · #{card.number}
          </p>
          <h2 className="font-semibold leading-snug">{card.title}</h2>
        </div>
        <ScoreBreakdown score={card.score} parts={card.scoreParts} />
      </div>

      <div className="flex flex-wrap gap-1.5">
        <span
          className={`badge ${difficultyTone[card.difficulty.level]}`}
          title={card.difficulty.reasons.join(", ")}
        >
          {card.difficulty.level}: {card.difficulty.reasons.slice(0, 2).join(", ")}
        </span>
        {card.labels.slice(0, 4).map((l) => (
          <span key={l} className="badge bg-zinc-100 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300">
            {l}
          </span>
        ))}
        {card.competition.crowded && (
          <span className="badge bg-orange-100 text-orange-800">
            🔥 crowded: {card.competition.claimants} people asked
          </span>
        )}
        {!card.competition.crowded && card.competition.claimants === 1 && (
          <span className="badge bg-amber-50 text-amber-800">1 person asked</span>
        )}
        {card.demoted && (
          <span
            className="badge bg-zinc-200 text-zinc-700"
            title="3+ FirstPR users saved this issue this week"
          >
            popular on FirstPR
          </span>
        )}
        {card.noLicense && (
          <span
            className="badge bg-red-100 text-red-800"
            title="Contributions to unlicensed repos are legally unclear"
          >
            No license
          </span>
        )}
        {card.license && <span className="badge bg-zinc-100 text-zinc-600">{card.license}</span>}
        {card.assignmentRequired && (
          <span className="badge bg-sky-50 text-sky-800">Get assigned before opening a PR</span>
        )}
      </div>

      {card.aiPolicy && (
        <p className="rounded-lg bg-violet-50 p-2 text-xs text-violet-900 dark:bg-violet-950 dark:text-violet-200">
          <strong>AI policy:</strong> {card.aiPolicy}
        </p>
      )}

      <p className="text-xs text-zinc-500">
        Opened {timeAgo(card.createdAt)} · last activity {timeAgo(card.lastActivityAt)} · {card.comments}{" "}
        comments · checked {timeAgo(checkedAt)}
      </p>

      {error && (
        <p role="alert" className="text-xs text-red-600">
          {error}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <Link href={`/brief?url=${encodeURIComponent(card.url)}`} className="btn-primary">
          Brief me
        </Link>
        <button className="btn-ghost" onClick={save} disabled={busy || saved || Boolean(taken)}>
          {saved ? "Saved ✓" : "Save"}
        </button>
        <a className="btn-ghost" href={card.url} target="_blank" rel="noreferrer" onClick={recheck}>
          Open on GitHub ↗
        </a>
      </div>
    </article>
  );
}
