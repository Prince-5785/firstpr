"use client";

import { Eye } from "lucide-react";
import { useEffect, useState } from "react";
import { api } from "./api";

export function Watchlist({ email, digestOptIn }: { email: string | null; digestOptIn: boolean }) {
  const [repos, setRepos] = useState<string[]>([]);
  const [draft, setDraft] = useState("");
  const [mail, setMail] = useState(email ?? "");
  const [optIn, setOptIn] = useState(digestOptIn);
  const [msg, setMsg] = useState<string | null>(null);

  useEffect(() => {
    api<{ repos: string[] }>("/api/me/watchlist")
      .then((r) => setRepos(r.repos))
      .catch((e: Error) => setMsg(e.message));
  }, []);

  async function add() {
    setMsg(null);
    try {
      setRepos(
        (await api<{ repos: string[] }>("/api/me/watchlist", { method: "POST", body: { repo: draft } }))
          .repos,
      );
      setDraft("");
    } catch (e) {
      setMsg((e as Error).message);
    }
  }
  async function remove(repo: string) {
    setRepos(
      (await api<{ repos: string[] }>("/api/me/watchlist", { method: "DELETE", body: { repo } })).repos,
    );
  }
  async function saveDigest() {
    setMsg(null);
    try {
      await api("/api/me/profile", {
        method: "PATCH",
        body: { digestOptIn: optIn, email: mail.trim() || null },
      });
      setMsg("Saved.");
    } catch (e) {
      setMsg((e as Error).message);
    }
  }

  return (
    <WatchlistView
      repos={repos}
      draft={draft}
      onDraft={setDraft}
      onAdd={() => void add()}
      onRemove={remove}
      mail={mail}
      onMail={setMail}
      optIn={optIn}
      onOptIn={setOptIn}
      onSaveDigest={saveDigest}
      msg={msg}
    />
  );
}

/** Presentational body, split out so /dev/preview renders the real markup from fixtures. */
export function WatchlistView({
  repos,
  draft,
  onDraft,
  onAdd,
  onRemove,
  mail,
  onMail,
  optIn,
  onOptIn,
  onSaveDigest,
  msg,
}: {
  repos: string[];
  draft: string;
  onDraft: (v: string) => void;
  onAdd: () => void;
  onRemove: (repo: string) => void;
  mail: string;
  onMail: (v: string) => void;
  optIn: boolean;
  onOptIn: (v: boolean) => void;
  onSaveDigest: () => void;
  msg: string | null;
}) {
  return (
    <div className="space-y-6">
      <section className="card space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="kicker">Followed repos</h2>
          <span className="font-mono text-xs text-muted tabular-nums">{repos.length}/10</span>
        </div>
        {repos.length === 0 && (
          <div className="rounded-control border border-dashed border-line-strong p-4 text-sm text-muted">
            <Eye aria-hidden className="mb-2 size-5 text-brand" />
            You aren&apos;t following any repos yet. Add one below as owner/repo.
          </div>
        )}
        <ul className="space-y-1">
          {repos.map((r) => (
            <li key={r} className="flex items-center gap-2 rounded-control bg-surface-2 px-3 py-1.5 text-sm">
              <a
                className="min-w-0 flex-1 truncate font-medium text-ink hover:text-brand-ink hover:underline"
                href={`https://github.com/${r}`}
                target="_blank"
                rel="noreferrer"
              >
                {r}
              </a>
              <button className="btn-ghost" onClick={() => onRemove(r)} aria-label={`Unfollow ${r}`}>
                Remove
              </button>
            </li>
          ))}
        </ul>
        <form
          className="flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            onAdd();
          }}
        >
          <label htmlFor="repo" className="sr-only">
            Repository
          </label>
          <input
            id="repo"
            className="input flex-1"
            placeholder="owner/repo"
            value={draft}
            onChange={(e) => onDraft(e.target.value)}
          />
          <button className="btn-primary" disabled={!draft || repos.length >= 10}>
            Follow
          </button>
        </form>
      </section>
      <section className="card space-y-3">
        <h2 className="kicker">Weekly email digest</h2>
        <p className="text-sm text-muted">
          New beginner issues from these repos that pass FirstPR&apos;s filters, once a week. One-click
          unsubscribe in every email.
        </p>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={optIn} onChange={(e) => onOptIn(e.target.checked)} /> Send me the
          weekly digest
        </label>
        <label htmlFor="email" className="block text-sm font-medium text-ink">
          Email
        </label>
        <input
          id="email"
          type="email"
          className="input w-full"
          value={mail}
          onChange={(e) => onMail(e.target.value)}
          placeholder="you@example.com"
        />
        <button className="btn-primary" onClick={onSaveDigest} disabled={optIn && !mail}>
          Save digest settings
        </button>
      </section>
      {msg && (
        <p role="status" className="text-sm text-body">
          {msg}
        </p>
      )}
    </div>
  );
}
