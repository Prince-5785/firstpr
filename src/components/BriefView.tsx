"use client";

import { AlertCircle, ArrowUpRight, Check, Copy, ThumbsDown, ThumbsUp, TriangleAlert } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { TAKEN_LABELS, timeAgo } from "@/lib/format";
import type { BriefingResponse } from "@/services/briefing";
import { api } from "./api";

export function BriefView({ initialUrl }: { initialUrl: string }) {
  const router = useRouter();
  const [url, setUrl] = useState(initialUrl);
  const [data, setData] = useState<BriefingResponse | null>(null);
  const [loading, setLoading] = useState(Boolean(initialUrl));
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [feedback, setFeedback] = useState<boolean | null>(null);

  const request = useCallback(
    (target: string) =>
      api<BriefingResponse>("/api/brief", { method: "POST", body: { url: target } })
        .then(setData, (e: Error) => setError(e.message))
        .finally(() => setLoading(false)),
    [],
  );

  function run(target: string) {
    setLoading(true);
    setError(null);
    setData(null);
    setFeedback(null);
    void request(target);
  }

  useEffect(() => {
    if (initialUrl) void request(initialUrl);
  }, [initialUrl, request]);

  async function sendFeedback(helpful: boolean) {
    if (!data) return;
    setFeedback(helpful);
    await api("/api/brief/feedback", {
      method: "POST",
      body: { issueUrl: data.briefing.issue.url, helpful },
    }).catch(() => setFeedback(null));
  }

  const b = data?.briefing;
  return (
    <div className="space-y-6">
      <form
        className="flex flex-wrap gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          router.replace(`/brief?url=${encodeURIComponent(url)}`);
          run(url);
        }}
      >
        <label htmlFor="issue-url" className="sr-only">
          GitHub issue URL
        </label>
        <input
          id="issue-url"
          className="input min-w-0 flex-1"
          placeholder="https://github.com/owner/repo/issues/123"
          value={url}
          onChange={(e) => setUrl(e.target.value)}
        />
        <button className="btn-primary" disabled={loading || !url}>
          {loading ? "Reading the repo…" : "Brief me"}
        </button>
      </form>

      {error && (
        <div role="alert" className="card flex items-start gap-3">
          <AlertCircle className="mt-0.5 size-5 shrink-0 text-red-700 dark:text-red-300" aria-hidden="true" />
          <div className="space-y-1">
            <p className="font-medium text-ink">Could not build the briefing</p>
            <p className="text-sm text-muted">{error}</p>
            <button className="btn-ghost mt-2" onClick={() => run(url)} disabled={!url}>
              Try again
            </button>
          </div>
        </div>
      )}
      {loading && (
        <div aria-live="polite" className="space-y-4">
          <p className="text-sm text-muted">
            Fetching the issue, the file tree and the most relevant files. This takes up to 20 seconds.
          </p>
          <div className="skeleton h-8 w-3/4" />
          {[0, 1, 2].map((i) => (
            <div key={i} className="card space-y-3" aria-hidden="true">
              <div className="skeleton h-3 w-28" />
              <div className="skeleton h-4 w-full" />
              <div className="skeleton h-4 w-5/6" />
            </div>
          ))}
        </div>
      )}

      {data && b && (
        <article className="space-y-6">
          {data.status && !data.status.available && (
            <p
              role="status"
              className="rounded-control bg-red-50 p-3 font-medium text-red-700 dark:bg-red-950 dark:text-red-300"
            >
              {TAKEN_LABELS[data.status.reason ?? ""] ?? "This issue is no longer free"}. Consider another
              issue.
            </p>
          )}
          <header className="space-y-2">
            <p className="kicker kicker-dot normal-case tracking-wide">
              {b.issue.repo} <span className="tabular-nums">#{b.issue.number}</span>
            </p>
            <h2 className="text-2xl font-bold text-balance text-ink">
              <a
                href={b.issue.url}
                target="_blank"
                rel="noreferrer"
                className="transition-colors hover:text-brand-ink"
              >
                {b.issue.title}
              </a>
            </h2>
            <p className="rounded-control bg-amber-100 p-2 font-mono text-[0.7rem] text-amber-900 dark:bg-amber-950 dark:text-amber-200">
              AI-generated, verify before acting. Model {b.model} · {data.cached ? "cached" : "fresh"} ·
              generated {timeAgo(b.generated_at)} · {data.remainingToday} briefings left today
            </p>
          </header>

          <Section title="Summary">
            <p className="whitespace-pre-line">{b.summary}</p>
          </Section>

          <Section title="Files to read">
            {b.files_confident ? (
              <ul className="space-y-3">
                {b.likely_files.map((f) => (
                  <li key={f.path}>
                    <a
                      className="font-mono text-sm break-all text-brand-ink hover:underline"
                      href={`https://github.com/${b.issue.repo}/blob/HEAD/${f.path}`}
                      target="_blank"
                      rel="noreferrer"
                    >
                      {f.path}
                    </a>
                    <p className="text-sm text-muted">{f.why}</p>
                  </li>
                ))}
              </ul>
            ) : (
              <p>
                Couldn&apos;t find the files confidently. Ask the maintainer where to start, or search the
                repo for the names in the issue.
              </p>
            )}
            <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-line pt-3 text-sm">
              <span className="text-muted">Were these the right files?</span>
              <button
                aria-label="Yes, right files"
                aria-pressed={feedback === true}
                className="btn-ghost"
                onClick={() => sendFeedback(true)}
              >
                <ThumbsUp className="size-4" aria-hidden="true" />
              </button>
              <button
                aria-label="No, wrong files"
                aria-pressed={feedback === false}
                className="btn-ghost"
                onClick={() => sendFeedback(false)}
              >
                <ThumbsDown className="size-4" aria-hidden="true" />
              </button>
              {feedback !== null && <span className="text-muted">Thanks!</span>}
            </div>
          </Section>

          {b.similar_prs.length > 0 && (
            <Section title="Similar merged PRs">
              <ul className="list-disc space-y-1 pl-5 text-sm">
                {b.similar_prs.map((p) => (
                  <li key={p.url}>
                    <a
                      href={p.url}
                      target="_blank"
                      rel="noreferrer"
                      className="text-brand-ink hover:underline"
                    >
                      {p.title}
                    </a>{" "}
                    <span className="font-mono text-xs text-muted">touched {p.file}</span>
                  </li>
                ))}
              </ul>
            </Section>
          )}

          <Section title="Rules">
            <ul className="space-y-1 text-sm">
              <li className="flex items-start gap-2">
                {b.rules.assignmentRequired && (
                  <TriangleAlert
                    className="mt-0.5 size-4 shrink-0 text-amber-700 dark:text-amber-300"
                    aria-hidden="true"
                  />
                )}
                {b.rules.assignmentRequired
                  ? "Get assigned before opening a PR."
                  : "No explicit assignment rule found. Commenting first is still polite."}
              </li>
              {b.rules.testCommand && (
                <li>
                  Test command: <code className="font-mono text-xs">{b.rules.testCommand}</code>
                </li>
              )}
              {b.rules.commitFormat && <li>Commits: {b.rules.commitFormat}</li>}
              {b.rules.aiPolicy && <li>AI policy: {b.rules.aiPolicy}</li>}
            </ul>
            <p className="mt-2 text-xs">
              <Link href="/guide#claim" className="text-brand-ink underline">
                How to claim an issue politely
              </Link>
            </p>
          </Section>

          <Section title="Setup">
            <ol className="list-decimal space-y-1 pl-5 text-sm">
              {b.setup_steps.map((s) => (
                <li key={s}>
                  <code className="font-mono text-xs break-all">{s}</code>
                </li>
              ))}
            </ol>
            <p className="mt-2 text-xs">
              <Link href="/guide#workflow" className="text-brand-ink underline">
                Fork → branch → commit → PR, step by step
              </Link>
            </p>
          </Section>

          <Section title="Plan">
            <ol className="list-decimal space-y-1 pl-5 text-sm">
              {b.plan.map((s) => (
                <li key={s}>{s}</li>
              ))}
            </ol>
            <p className="mt-2 text-xs text-muted">
              FirstPR explains; you write the code. Understand every line you submit.
            </p>
          </Section>

          {b.questions_to_ask_maintainer.length > 0 && (
            <Section title="Questions for the maintainer">
              <ul className="list-disc space-y-1 pl-5 text-sm">
                {b.questions_to_ask_maintainer.map((q) => (
                  <li key={q}>{q}</li>
                ))}
              </ul>
            </Section>
          )}

          <Section title="Draft claim comment">
            <p className="mb-2 text-xs text-muted">Copy it. FirstPR never posts for you.</p>
            <pre className="whitespace-pre-wrap rounded-control bg-surface-2 p-3 font-mono text-xs text-body">
              {b.claim_comment_draft}
            </pre>
            <button
              className="btn-ghost mt-2"
              onClick={async () => {
                await navigator.clipboard.writeText(b.claim_comment_draft);
                setCopied(true);
              }}
            >
              {copied ? (
                <Check className="size-4" aria-hidden="true" />
              ) : (
                <Copy className="size-4" aria-hidden="true" />
              )}
              {copied ? "Copied" : "Copy"}
            </button>
          </Section>

          {b.deepwiki_url && (
            <p className="text-sm text-body">
              For architecture-level reading:{" "}
              <a
                href={b.deepwiki_url}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 text-brand-ink underline"
              >
                DeepWiki page for {b.issue.repo} <ArrowUpRight className="size-4" aria-hidden="true" />
              </a>
            </p>
          )}
        </article>
      )}
    </div>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="card">
      <h3 className="kicker kicker-dot mb-3">{title}</h3>
      <div className="space-y-2 text-body">{children}</div>
    </section>
  );
}
