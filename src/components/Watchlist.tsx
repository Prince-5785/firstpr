"use client";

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
    <div className="space-y-6">
      <section className="card space-y-3">
        <h2 className="font-semibold">Followed repos ({repos.length}/10)</h2>
        <ul className="space-y-1">
          {repos.map((r) => (
            <li key={r} className="flex items-center gap-2 text-sm">
              <a
                className="flex-1 hover:underline"
                href={`https://github.com/${r}`}
                target="_blank"
                rel="noreferrer"
              >
                {r}
              </a>
              <button className="btn-ghost" onClick={() => remove(r)} aria-label={`Unfollow ${r}`}>
                Remove
              </button>
            </li>
          ))}
        </ul>
        <form
          className="flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            void add();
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
            onChange={(e) => setDraft(e.target.value)}
          />
          <button className="btn-primary" disabled={!draft || repos.length >= 10}>
            Follow
          </button>
        </form>
      </section>
      <section className="card space-y-3">
        <h2 className="font-semibold">Weekly email digest</h2>
        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          New beginner issues from these repos that pass FirstPR&apos;s filters, once a week. One-click
          unsubscribe in every email.
        </p>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={optIn} onChange={(e) => setOptIn(e.target.checked)} /> Send me the
          weekly digest
        </label>
        <label htmlFor="email" className="block text-sm font-medium">
          Email
        </label>
        <input
          id="email"
          type="email"
          className="input w-full"
          value={mail}
          onChange={(e) => setMail(e.target.value)}
          placeholder="you@example.com"
        />
        <button className="btn-primary" onClick={saveDigest} disabled={optIn && !mail}>
          Save digest settings
        </button>
      </section>
      {msg && (
        <p role="status" className="text-sm">
          {msg}
        </p>
      )}
    </div>
  );
}
