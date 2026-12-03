"use client";

import { CircleAlert } from "lucide-react";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { KNOWN_LANGUAGES } from "@/domain/skills";
import { api } from "./api";
import { ChipsInput } from "./ChipsInput";

interface ProfileResponse {
  profile: { languages: string[]; topics: string[]; difficulty: string; onboarded: boolean };
  detected: { languages: string[]; topics: string[] } | null;
}

export function OnboardingForm() {
  const router = useRouter();
  const [languages, setLanguages] = useState<string[]>([]);
  const [topics, setTopics] = useState<string[]>([]);
  const [difficulty, setDifficulty] = useState("any");
  const [state, setState] = useState<"loading" | "ready" | "saving">("loading");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api<ProfileResponse>("/api/me/profile?detect=1")
      .then(({ profile, detected }) => {
        const useDetected = !profile.onboarded && detected;
        setLanguages(useDetected ? detected.languages : profile.languages);
        setTopics(useDetected ? detected.topics : profile.topics);
        setDifficulty(profile.difficulty);
        setState("ready");
      })
      .catch((e: Error) => {
        setError(e.message);
        setState("ready");
      });
  }, []);

  async function save() {
    setState("saving");
    setError(null);
    try {
      await api("/api/me/profile", {
        method: "PATCH",
        body: { languages, topics, difficulty, onboarded: true },
      });
      router.push("/issues");
    } catch (e) {
      setError((e as Error).message);
      setState("ready");
    }
  }

  if (state === "loading")
    return (
      <div className="card space-y-4" aria-live="polite">
        <p className="kicker">Reading your GitHub profile…</p>
        <div className="skeleton h-10" />
        <div className="skeleton h-10" />
        <div className="skeleton h-10 w-1/2" />
      </div>
    );
  return (
    <OnboardingFields
      languages={languages}
      onLanguages={setLanguages}
      topics={topics}
      onTopics={setTopics}
      difficulty={difficulty}
      onDifficulty={setDifficulty}
      error={error}
      saving={state === "saving"}
      onSave={save}
    />
  );
}

/** Presentational body, split out so /dev/preview renders the real markup from fixtures. */
export function OnboardingFields({
  languages,
  onLanguages,
  topics,
  onTopics,
  difficulty,
  onDifficulty,
  error,
  saving,
  onSave,
}: {
  languages: string[];
  onLanguages: (v: string[]) => void;
  topics: string[];
  onTopics: (v: string[]) => void;
  difficulty: string;
  onDifficulty: (v: string) => void;
  error: string | null;
  saving: boolean;
  onSave: () => void;
}) {
  return (
    <fieldset className="card space-y-5">
      <legend className="sr-only">Your languages, interests and difficulty</legend>
      <ChipsInput
        label="Languages (top 5 from your repos)"
        values={languages}
        onChange={onLanguages}
        placeholder="Add a language and press Enter"
        suggestions={KNOWN_LANGUAGES}
      />
      <ChipsInput
        label="Interests (top 10 topics from your stars)"
        values={topics}
        onChange={onTopics}
        placeholder="e.g. react, cli, ml"
      />
      <div className="space-y-1.5">
        <label htmlFor="difficulty" className="block text-sm font-medium text-ink">
          Preferred difficulty
        </label>
        <select
          id="difficulty"
          className="input w-full sm:w-48"
          value={difficulty}
          onChange={(e) => onDifficulty(e.target.value)}
        >
          <option value="any">Any</option>
          <option value="easy">Easy</option>
          <option value="medium">Medium</option>
          <option value="hard">Hard</option>
        </select>
      </div>
      {error && (
        <p role="alert" className="flex items-start gap-1.5 text-sm text-red-700 dark:text-red-300">
          <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          <span>{error}</span>
        </p>
      )}
      <button className="btn-primary" onClick={onSave} disabled={saving || languages.length === 0}>
        {saving ? "Saving…" : "Show me issues"}
      </button>
      {languages.length === 0 && <p className="text-sm text-muted">Add at least one language.</p>}
    </fieldset>
  );
}
