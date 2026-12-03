"use client";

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
        <p role="alert" className="card text-red-700">
          {error}
        </p>
      )}
      {loading && (
        <p aria-live="polite">
          Fetching the issue, the file tree and the most relevant files. This takes up to 20 seconds.
        </p>
      )}

      {data && b && (
        <article className="space-y-6">
          {data.status && !data.status.available && (
            <p
              role="status"
              className="rounded-lg bg-red-50 p-3 font-medium text-red-700 dark:bg-red-950 dark:text-red-300"
            >
              {TAKEN_LABELS[data.status.reason ?? ""] ?? "This issue is no longer free"}. Consider another
              issue.
            </p>
          )}
          <header className="space-y-1">
            <p className="text-sm text-zinc-500">
              {b.issue.repo} #{b.issue.number}
            </p>
            <h1 className="text-2xl font-bold">
              <a href={b.issue.url} target="_blank" rel="noreferrer" className="hover:underline">
                {b.issue.title}
              </a>
            </h1>
            <p className="rounded-lg bg-amber-50 p-2 text-xs text-amber-900 dark:bg-amber-950 dark:text-amber-200">
              AI-generated, verify before acting. Model {b.model} · {data.cached ? "cached" : "fresh"} ·
              generated {timeAgo(b.generated_at)} · {data.remainingToday} briefings left today
            </p>
          </header>

          <Section title="What is being asked">
            <p className="whitespace-pre-line">{b.summary}</p>
          </Section>

          <Section title="Files to look at">
            {b.files_confident ? (
              <ul className="space-y-2">
                {b.likely_files.map((f) => (
                  <li key={f.path}>
                    <a
                      className="font-mono text-sm text-emerald-700 hover:underline dark:text-emerald-400"
                      href={`https://github.com/${b.issue.repo}/blob/HEAD/${f.path}`}
                      target="_blank"
                      rel="noreferrer"
                    >
                      {f.path}
                    </a>
                    <p className="text-sm text-zinc-600 dark:text-zinc-400">{f.why}</p>
                  </li>
                ))}
              </ul>
            ) : (
              <p>
                Couldn&apos;t find the files confidently. Ask the maintainer where to start, or search the
                repo for the names in the issue.
              </p>
            )}
            <div className="mt-3 flex items-center gap-2 text-sm">
              <span>Were these the right files?</span>
              <button
                aria-pressed={feedback === true}
                className="btn-ghost"
                onClick={() => sendFeedback(true)}
              >
                👍
              </button>
              <button
                aria-pressed={feedback === false}
                className="btn-ghost"
                onClick={() => sendFeedback(false)}
              >
                👎
              </button>
              {feedback !== null && <span className="text-zinc-500">Thanks!</span>}
            </div>
          </Section>

          {b.similar_prs.length > 0 && (
            <Section title="Similar merged PRs (real examples of accepted changes)">
              <ul className="list-disc space-y-1 pl-5 text-sm">
                {b.similar_prs.map((p) => (
                  <li key={p.url}>
                    <a
                      href={p.url}
                      target="_blank"
                      rel="noreferrer"
                      className="text-emerald-700 hover:underline"
                    >
                      {p.title}
                    </a>{" "}
                    <span className="text-zinc-500">touched {p.file}</span>
                  </li>
                ))}
              </ul>
            </Section>
          )}

          <Section title="Contribution rules">
            <ul className="space-y-1 text-sm">
              <li>
                {b.rules.assignmentRequired
                  ? "⚠️ Get assigned before opening a PR."
                  : "No explicit assignment rule found. Commenting first is still polite."}
              </li>
              {b.rules.testCommand && (
                <li>
                  Test command: <code>{b.rules.testCommand}</code>
                </li>
              )}
              {b.rules.commitFormat && <li>Commits: {b.rules.commitFormat}</li>}
              {b.rules.aiPolicy && <li>AI policy: {b.rules.aiPolicy}</li>}
            </ul>
            <p className="mt-2 text-xs">
              <Link href="/guide#claim" className="underline">
                How to claim an issue politely
              </Link>
            </p>
          </Section>

          <Section title="Set up the project">
            <ol className="list-decimal space-y-1 pl-5 text-sm">
              {b.setup_steps.map((s) => (
                <li key={s}>
                  <code>{s}</code>
                </li>
              ))}
            </ol>
            <p className="mt-2 text-xs">
              <Link href="/guide#workflow" className="underline">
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
            <p className="mt-2 text-xs text-zinc-500">
              FirstPR explains; you write the code. Understand every line you submit.
            </p>
          </Section>

          {b.questions_to_ask_maintainer.length > 0 && (
            <Section title="Questions worth asking">
              <ul className="list-disc space-y-1 pl-5 text-sm">
                {b.questions_to_ask_maintainer.map((q) => (
                  <li key={q}>{q}</li>
                ))}
              </ul>
            </Section>
          )}

          <Section title="Draft claim comment (copy it, FirstPR never posts)">
            <pre className="whitespace-pre-wrap rounded-lg bg-zinc-100 p-3 text-sm dark:bg-zinc-800">
              {b.claim_comment_draft}
            </pre>
            <button
              className="btn-ghost mt-2"
              onClick={async () => {
                await navigator.clipboard.writeText(b.claim_comment_draft);
                setCopied(true);
              }}
            >
              {copied ? "Copied ✓" : "Copy"}
            </button>
          </Section>

          {b.deepwiki_url && (
            <p className="text-sm">
              For architecture-level reading:{" "}
              <a
                href={b.deepwiki_url}
                target="_blank"
                rel="noreferrer"
                className="text-emerald-700 underline"
              >
                DeepWiki page for {b.issue.repo}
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
      <h2 className="mb-2 font-semibold">{title}</h2>
      {children}
    </section>
  );
}
