"use client";

import { useCallback, useEffect, useState } from "react";
import { mapLimit } from "@/lib/async";
import { HIDDEN_LABELS } from "@/lib/format";
import type { FinderResult } from "@/services/finder";
import { api } from "./api";
import { IssueCard } from "./IssueCard";

interface Filters {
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

const INITIAL: Filters = {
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

/** Loads issues; lazily fills "score pending" repos, then reloads once from cache (SPEC §8). */
async function fetchIssues(f: Filters, onPartial: (r: FinderResult) => void): Promise<FinderResult> {
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(f)) if (v !== "" && v !== false) qs.set(k, String(v));
  const first = await api<FinderResult>(`/api/issues?${qs}`);
  if (first.pendingRepos.length === 0) return first;
  onPartial(first);
  await mapLimit(first.pendingRepos, 4, (repo) => api(`/api/repo-stats/${repo}`).catch(() => null));
  return api<FinderResult>(`/api/issues?${qs}`);
}

export function Finder({ languages, topics }: { languages: string[]; topics: string[] }) {
  const [filters, setFilters] = useState<Filters>(INITIAL);
  const [result, setResult] = useState<FinderResult | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const run = useCallback(
    (f: Filters) =>
      fetchIssues(f, setResult)
        .then(setResult, (e: Error) => setError(e.message))
        .finally(() => setLoading(false)),
    [],
  );

  useEffect(() => {
    void run(INITIAL);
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
    <div className="grid gap-6 lg:grid-cols-[16rem_1fr]">
      <aside className="space-y-4" aria-label="Filters">
        <div role="tablist" className="flex gap-1 rounded-lg bg-zinc-200 p-1 dark:bg-zinc-800">
          {(["for-you", "all"] as const).map((t) => (
            <button
              key={t}
              role="tab"
              aria-selected={filters.tab === t}
              className={`flex-1 rounded-md px-2 py-1 text-sm ${filters.tab === t ? "bg-white shadow dark:bg-zinc-900" : ""}`}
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
          <legend className="text-sm font-medium">Repo stars</legend>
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
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={filters.hideCrowded}
            onChange={(e) => set("hideCrowded", e.target.checked)}
          />{" "}
          Hide crowded issues
        </label>
      </aside>

      <section aria-live="polite" aria-busy={loading} className="space-y-4">
        {error && (
          <p role="alert" className="card text-red-700">
            {error}
          </p>
        )}
        {result && (
          <p className="text-sm text-zinc-500">
            {result.issues.length} issues in {result.languages.join(", ") || "no languages"}.
            {hiddenTotal > 0 &&
              ` Hidden: ${Object.entries(result.hidden)
                .map(([k, n]) => `${n} ${HIDDEN_LABELS[k] ?? k}`)
                .join(", ")}.`}
            {result.topicFallback && " None matched your starred topics, so this shows all issues."}
          </p>
        )}
        {loading && !result && <p>Searching GitHub and checking each issue…</p>}
        {result?.issues.length === 0 && !loading && (
          <p className="card">No issues match. Try the All tab, another language, or fewer filters.</p>
        )}
        {result?.issues.map((card) => (
          <IssueCard key={card.url} card={card} onTaken={remove} />
        ))}
      </section>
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
      <label htmlFor={id} className="block text-sm font-medium">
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
