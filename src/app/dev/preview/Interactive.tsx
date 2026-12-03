"use client";
import { useState } from "react";
import { BriefingArticle } from "@/components/BriefView";
import { GROUPS, PrGroupCard, SavedRow } from "@/components/Dashboard";
import { FilterBar, INITIAL, NoMatches, type Filters } from "@/components/Finder";
import { IssueCard } from "@/components/IssueCard";
import { OnboardingFields } from "@/components/OnboardingForm";
import { WatchlistView } from "@/components/Watchlist";
import type { Fixtures } from "./fixtures";

// Client wrappers: the real components take callbacks, which a server component cannot pass.
// Fixtures arrive as props from the server page so server and client render identical text.
const noop = () => {};

export function PreviewCards({ issues }: { issues: Fixtures["issues"] }) {
  return (
    <div className="space-y-4">
      {issues.map((card) => (
        <IssueCard key={card.url} card={card} onTaken={noop} />
      ))}
    </div>
  );
}

export function PreviewFinder() {
  const [filters, setFilters] = useState<Filters>(INITIAL);
  const set = <K extends keyof Filters>(k: K, v: Filters[K]) => setFilters((f) => ({ ...f, [k]: v }));
  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-[16rem_minmax(0,1fr)]">
      <FilterBar filters={filters} set={set} languages={["TypeScript", "Python"]} topics={["cli", "docs"]} />
      <div className="space-y-4">
        <NoMatches onShowAll={() => set("tab", "all")} />
      </div>
    </div>
  );
}

export function PreviewBriefing({ data }: { data: Fixtures["briefing"] }) {
  const [feedback, setFeedback] = useState<boolean | null>(null);
  const [copied, setCopied] = useState(false);
  return (
    <BriefingArticle
      data={data}
      feedback={feedback}
      onFeedback={setFeedback}
      copied={copied}
      onCopy={() => setCopied(true)}
    />
  );
}

export function PreviewDashboard({ data }: { data: Fixtures["dashboard"] }) {
  return (
    <div className="space-y-8">
      <ul className="space-y-2">
        {data.saved.map((s) => (
          <SavedRow key={s.issueUrl} s={s} onStatus={noop} onRemove={noop} />
        ))}
      </ul>
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        {GROUPS.map(([key, label]) => (
          <PrGroupCard key={key} group={key} label={label} prs={data.prs[key]} />
        ))}
      </div>
    </div>
  );
}

export function PreviewWatchlist({ repos: initial }: { repos: string[] }) {
  const [repos, setRepos] = useState(initial);
  const [draft, setDraft] = useState("");
  const [mail, setMail] = useState("");
  const [optIn, setOptIn] = useState(false);
  return (
    <WatchlistView
      repos={repos}
      draft={draft}
      onDraft={setDraft}
      onAdd={() => {
        setRepos((r) => [...r, draft]);
        setDraft("");
      }}
      onRemove={(r) => setRepos((rs) => rs.filter((x) => x !== r))}
      mail={mail}
      onMail={setMail}
      optIn={optIn}
      onOptIn={setOptIn}
      onSaveDigest={noop}
      msg={null}
    />
  );
}

export function PreviewOnboarding({ initial }: { initial: string[] }) {
  const [languages, setLanguages] = useState(initial);
  const [topics, setTopics] = useState(initial.length ? ["cli", "docs"] : []);
  const [difficulty, setDifficulty] = useState("any");
  return (
    <OnboardingFields
      languages={languages}
      onLanguages={setLanguages}
      topics={topics}
      onTopics={setTopics}
      difficulty={difficulty}
      onDifficulty={setDifficulty}
      error={null}
      saving={false}
      onSave={noop}
    />
  );
}
