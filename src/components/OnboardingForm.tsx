"use client";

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

  if (state === "loading") return <p aria-live="polite">Reading your GitHub profile…</p>;
  return (
    <div className="card space-y-5">
      <ChipsInput
        label="Languages (top 5 from your repos)"
        values={languages}
        onChange={setLanguages}
        placeholder="Add a language and press Enter"
        suggestions={KNOWN_LANGUAGES}
      />
      <ChipsInput
        label="Interests (top 10 topics from your stars)"
        values={topics}
        onChange={setTopics}
        placeholder="e.g. react, cli, ml"
      />
      <div className="space-y-1">
        <label htmlFor="difficulty" className="block text-sm font-medium">
          Preferred difficulty
        </label>
        <select
          id="difficulty"
          className="input"
          value={difficulty}
          onChange={(e) => setDifficulty(e.target.value)}
        >
          <option value="any">Any</option>
          <option value="easy">Easy</option>
          <option value="medium">Medium</option>
          <option value="hard">Hard</option>
        </select>
      </div>
      {error && (
        <p role="alert" className="text-sm text-red-600">
          {error}
        </p>
      )}
      <button className="btn-primary" onClick={save} disabled={state === "saving" || languages.length === 0}>
        {state === "saving" ? "Saving…" : "Show me issues"}
      </button>
      {languages.length === 0 && <p className="text-sm text-zinc-500">Add at least one language.</p>}
    </div>
  );
}
