"use client";

import { AlertCircle, SearchX } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { mapLimit } from "@/lib/async";
import { HIDDEN_LABELS } from "@/lib/format";
import type { FinderResult } from "@/services/finder";
import { api } from "./api";
import { IssueCard } from "./IssueCard";

export interface Filters {
  tab: "for-you" | "all";
  lang: string;
  topic: string;
  difficulty: string;
  minScore: string;
  minStars: string;
  maxStars: string;
  labels: "beginner" | "all";
  hideCrowded: boolean;
}

export const INITIAL: Filters = {
  tab: "for-you",
  lang: "",
  topic: "",
  difficulty: "",
  minScore: "",
  minStars: "",
  maxStars: "",
  labels: "beginner",
  hideCrowded: false,
};

/**
 * Shows a fast first answer (cached searches and claim checks), fills "score pending" repos, then loads
 * the full, freshly checked list once (SPEC §8).
 */
async function fetchIssues(
  f: Filters,
  onPartial: (r: FinderResult) => void,
  signal: AbortSignal,
): Promise<FinderResult> {
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(f)) if (v !== "" && v !== false) qs.set(k, String(v));
  const first = await api<FinderResult>(`/api/issues?${qs}&phase=fast`, { signal });
  if (first.complete) return first;
  onPartial(first);
  await mapLimit(first.pendingRepos, 4, (repo) =>
    api(`/api/repo-stats/${repo}`, { signal }).catch(() => null),
  );
  return api<FinderResult>(`/api/issues?${qs}&phase=full`, { signal });
}

export function Finder({ languages, topics }: { languages: string[]; topics: string[] }) {
  const [filters, setFilters] = useState<Filters>(INITIAL);
  const [result, setResult] = useState<FinderResult | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const inflight = useRef<AbortController | null>(null);

  // Each run cancels the one before it, so a slow answer for old filters can't replace the current list.
  const run = useCallback(async (f: Filters) => {
    inflight.current?.abort();
    const { signal } = (inflight.current = new AbortController());
    try {
      const r = await fetchIssues(f, (partial) => !signal.aborted && setResult(partial), signal);
      if (!signal.aborted) setResult(r);
    } catch (e) {
      if (!signal.aborted) setError((e as Error).message);
    } finally {
      if (!signal.aborted) setLoading(false);
    }
  }, []);
  const checking = loading && result?.issues.some((i) => i.checkedAt === null);

  useEffect(() => {
    void run(INITIAL);
    return () => inflight.current?.abort();
  }, [run]);

  const set = <K extends keyof Filters>(k: K, v: Filters[K]) => {
    const next = { ...filters, [k]: v };
    setFilters(next);
    setLoading(true);
    setError(null);
    void run(next);
  };
  const remove = (url: string) =>
    setResult((r) => (r ? { ...r, issues: r.issues.filter((i) => i.url !== url) } : r));
  const hiddenTotal = Object.values(result?.hidden ?? {}).reduce((a, b) => a + b, 0);

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-[16rem_minmax(0,1fr)]">
      <FilterBar filters={filters} set={set} languages={languages} topics={topics} />

      <section aria-live="polite" aria-busy={loading} className="space-y-4">
        {error && (
          <div role="alert" className="card flex items-start gap-3">
            <AlertCircle
              className="mt-0.5 size-5 shrink-0 text-red-700 dark:text-red-300"
              aria-hidden="true"
            />
            <div className="space-y-2">
              <p className="font-medium text-ink">Could not load issues</p>
              <p className="text-sm text-muted">{error}</p>
              <button className="btn-ghost" onClick={() => set("tab", filters.tab)}>
                Try again
              </button>
            </div>
          </div>
        )}
        {result && (
          <p className="font-mono text-xs text-muted">
            <span className="tabular-nums">{result.issues.length}</span> issues in{" "}
            {result.languages.join(", ") || "no languages"}.
            {hiddenTotal > 0 &&
              ` Hidden: ${Object.entries(result.hidden)
                .map(([k, n]) => `${n} ${HIDDEN_LABELS[k] ?? k}`)
                .join(", ")}.`}
            {result.topicFallback && " None matched your starred topics, so this shows all issues."}
            {checking && " Checking each issue for claims and linked PRs…"}
          </p>
        )}
        {loading && !result && (
          <div className="space-y-4">
            <p className="text-sm text-muted">Searching GitHub and checking each issue…</p>
            {[0, 1, 2].map((i) => (
              <div key={i} className="card space-y-3" aria-hidden="true">
                <div className="skeleton h-3 w-40" />
                <div className="skeleton h-5 w-3/4" />
                <div className="flex gap-2">
                  <div className="skeleton h-5 w-16 rounded-full" />
                  <div className="skeleton h-5 w-20 rounded-full" />
                </div>
                <div className="skeleton h-9 w-32" />
              </div>
            ))}
          </div>
        )}
        {result?.issues.length === 0 && !loading && <NoMatches onShowAll={() => set("tab", "all")} />}
        {result?.issues.map((card) => (
          <IssueCard key={card.url} card={card} onTaken={remove} />
        ))}
      </section>
    </div>
  );
}

/** Filter sidebar, split out so /dev/preview renders the real markup without fetching. */
export function FilterBar({
  filters,
  set,
  languages,
  topics,
}: {
  filters: Filters;
  set: <K extends keyof Filters>(k: K, v: Filters[K]) => void;
  languages: string[];
  topics: string[];
}) {
  return (
    <aside className="card h-fit space-y-4 lg:sticky lg:top-4" aria-label="Filters">
      <div role="tablist" className="flex gap-1 rounded-control bg-surface-2 p-1">
        {(["for-you", "all"] as const).map((t) => (
          <button
            key={t}
            role="tab"
            aria-selected={filters.tab === t}
            className={`flex-1 rounded-control px-2 py-1.5 text-sm font-medium transition-colors ${filters.tab === t ? "bg-surface text-ink shadow-card" : "text-muted hover:text-ink"}`}
            onClick={() => set("tab", t)}
          >
            {t === "for-you" ? "For You" : "All"}
          </button>
        ))}
      </div>
      <Select
        label="Language"
        value={filters.lang}
        onChange={(v) => set("lang", v)}
        options={[["", "All my languages"], ...languages.map((l) => [l, l] as [string, string])]}
      />
      <Select
        label="Topic"
        value={filters.topic}
        onChange={(v) => set("topic", v)}
        options={[["", "Any topic"], ...topics.map((t) => [t, t] as [string, string])]}
      />
      <Select
        label="Difficulty"
        value={filters.difficulty}
        onChange={(v) => set("difficulty", v)}
        options={[
          ["", "Any"],
          ["easy", "Easy"],
          ["medium", "Medium"],
          ["hard", "Hard"],
        ]}
      />
      <Select
        label="Minimum score"
        value={filters.minScore}
        onChange={(v) => set("minScore", v)}
        options={[
          ["", "Any"],
          ["40", "40+"],
          ["55", "55+"],
          ["70", "70+"],
        ]}
      />
      <fieldset className="space-y-1">
        <legend className="mb-1 text-sm font-medium text-ink">Repo stars</legend>
        <div className="flex gap-2">
          <input
            aria-label="Minimum stars"
            className="input w-full"
            inputMode="numeric"
            placeholder="min"
            value={filters.minStars}
            onChange={(e) => set("minStars", e.target.value.replace(/\D/g, ""))}
          />
          <input
            aria-label="Maximum stars"
            className="input w-full"
            inputMode="numeric"
            placeholder="max"
            value={filters.maxStars}
            onChange={(e) => set("maxStars", e.target.value.replace(/\D/g, ""))}
          />
        </div>
      </fieldset>
      <Select
        label="Labels"
        value={filters.labels}
        onChange={(v) => set("labels", v as Filters["labels"])}
        options={[
          ["beginner", "Good first issue only"],
          ["all", "+ help wanted"],
        ]}
      />
      <label className="flex items-center gap-2 text-sm text-body">
        <input
          type="checkbox"
          className="size-4 accent-brand"
          checked={filters.hideCrowded}
          onChange={(e) => set("hideCrowded", e.target.checked)}
        />{" "}
        Hide crowded issues
      </label>
    </aside>
  );
}

export function NoMatches({ onShowAll }: { onShowAll: () => void }) {
  return (
    <div className="card flex items-start gap-3">
      <SearchX className="mt-0.5 size-5 shrink-0 text-muted" aria-hidden="true" />
      <div className="space-y-2">
        <p className="font-medium text-ink">No issues match</p>
        <p className="text-sm text-muted">Try the All tab, another language, or fewer filters.</p>
        <button className="btn-ghost" onClick={onShowAll}>
          Show all issues
        </button>
      </div>
    </div>
  );
}

function Select({
  label,
  value,
  onChange,
  options,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  options: [string, string][];
}) {
  const id = `f-${label.replace(/\W/g, "")}`;
  return (
    <div className="space-y-1">
      <label htmlFor={id} className="block text-sm font-medium text-ink">
        {label}
      </label>
      <select id={id} className="input w-full" value={value} onChange={(e) => onChange(e.target.value)}>
        {options.map(([v, l]) => (
          <option key={v} value={v}>
            {l}
          </option>
        ))}
      </select>
    </div>
  );
}
