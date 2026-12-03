export function topCounts(values: (string | null | undefined)[], limit: number): string[] {
  const counts = new Map<string, number>();
  for (const v of values) {
    if (!v) continue;
    counts.set(v, (counts.get(v) ?? 0) + 1);
  }
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, limit)
    .map(([k]) => k);
}

/** Top 5 languages across the user's public repos (SPEC F1). */
export function detectLanguages(repos: { language?: string | null; fork?: boolean }[]): string[] {
  return topCounts(
    repos.filter((r) => !r.fork).map((r) => r.language),
    5,
  );
}

/** Top 10 topics across starred repos (SPEC F1). */
export function detectTopics(starred: { topics?: string[] }[]): string[] {
  return topCounts(
    starred.flatMap((r) => r.topics ?? []),
    10,
  );
}

const TOPIC_RE = /^[a-z0-9][a-z0-9-]{0,49}$/;
export function normaliseTopics(topics: string[]): string[] {
  return [
    ...new Set(
      topics.map((t) => t.trim().toLowerCase().replace(/\s+/g, "-")).filter((t) => TOPIC_RE.test(t)),
    ),
  ].slice(0, 20);
}

export const KNOWN_LANGUAGES = [
  "TypeScript",
  "JavaScript",
  "Python",
  "Go",
  "Rust",
  "Java",
  "Kotlin",
  "C",
  "C++",
  "C#",
  "Ruby",
  "PHP",
  "Swift",
  "Dart",
  "Scala",
  "Elixir",
  "Haskell",
  "Shell",
  "Lua",
  "R",
  "Julia",
  "Zig",
  "Vue",
  "HTML",
  "CSS",
];

export function normaliseLanguages(langs: string[]): string[] {
  const byLower = new Map(KNOWN_LANGUAGES.map((l) => [l.toLowerCase(), l]));
  return [
    ...new Set(
      langs
        .map((l) => byLower.get(l.trim().toLowerCase()) ?? l.trim())
        .filter((l) => /^[\w#+. -]{1,30}$/.test(l)),
    ),
  ].slice(0, 10);
}
