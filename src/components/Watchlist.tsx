"use client";

import { CircleCheck, Eye, MailWarning } from "lucide-react";
import { useEffect, useState } from "react";
import { api } from "./api";

export type EmailStatus = "none" | "confirmed" | "pending";

export function Watchlist({
  email,
  emailVerified,
  digestOptIn,
}: {
  email: string | null;
  emailVerified: boolean;
  digestOptIn: boolean;
}) {
  const [repos, setRepos] = useState<string[]>([]);
  const [draft, setDraft] = useState("");
  const [mail, setMail] = useState(email ?? "");
  const [optIn, setOptIn] = useState(digestOptIn);
  const [saved, setSaved] = useState({ email, verified: emailVerified });
  const [msg, setMsg] = useState<string | null>(null);

  useEffect(() => {
    api<{ repos: string[] }>("/api/me/watchlist")
      .then((r) => setRepos(r.repos))
      .catch((e: Error) => setMsg(e.message));
  }, []);

  /** Runs a user action, clearing the last message and showing the error if it fails. */
  async function attempt(action: () => Promise<void>) {
    setMsg(null);
    try {
      await action();
    } catch (e) {
      setMsg((e as Error).message);
    }
  }
  const watchlist = (method: "POST" | "DELETE", repo: string) =>
    api<{ repos: string[] }>("/api/me/watchlist", { method, body: { repo } }).then((r) => setRepos(r.repos));

  const add = () =>
    attempt(async () => {
      await watchlist("POST", draft);
      setDraft("");
    });
  const remove = (repo: string) => attempt(() => watchlist("DELETE", repo));
  const saveDigest = () =>
    attempt(async () => {
      const r = await api<{
        profile: { email: string | null; emailVerified: boolean };
        confirmationSent: boolean;
      }>("/api/me/profile", {
        method: "PATCH",
        body: { digestOptIn: optIn, email: mail.trim() || null },
      });
      setSaved({ email: r.profile.email, verified: r.profile.emailVerified });
      if (r.confirmationSent)
        setMsg(
          `Saved. We sent a confirmation link to ${r.profile.email}. The digest starts once you confirm.`,
        );
      else if (r.profile.email && !r.profile.emailVerified)
        setMsg("Saved. This address isn't confirmed yet, so no digest is sent. Use “Resend link”.");
      else setMsg("Saved.");
    });
  const resend = () =>
    attempt(async () => {
      await api("/api/verify-email", { method: "POST", body: {} });
      setMsg(`We sent a new confirmation link to ${saved.email}.`);
    });
  // Status of the address as saved; while the field is being edited it doesn't apply yet.
  const emailStatus: EmailStatus =
    !saved.email || saved.email.toLowerCase() !== mail.trim().toLowerCase()
      ? "none"
      : saved.verified
        ? "confirmed"
        : "pending";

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
      emailStatus={emailStatus}
      onResend={() => void resend()}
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
  emailStatus = "none",
  onResend,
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
  emailStatus?: EmailStatus;
  onResend?: () => void;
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
                className="min-w-0 flex-1 truncate link-quiet font-medium"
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
          autoComplete="email"
          spellCheck={false}
          aria-describedby={emailStatus === "none" ? undefined : "email-status"}
        />
        {emailStatus === "confirmed" && (
          <p
            id="email-status"
            className="flex items-center gap-1.5 text-sm text-emerald-700 dark:text-emerald-300"
          >
            <CircleCheck className="size-4 shrink-0" aria-hidden="true" /> Confirmed
          </p>
        )}
        {emailStatus === "pending" && (
          <p
            id="email-status"
            className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-amber-800 dark:text-amber-300"
          >
            <MailWarning className="size-4 shrink-0" aria-hidden="true" />
            Not confirmed yet. Check your inbox; no digest is sent until you confirm.
            {onResend && (
              <button type="button" className="link text-sm" onClick={onResend}>
                Resend link
              </button>
            )}
          </p>
        )}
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
