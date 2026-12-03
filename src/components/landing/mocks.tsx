import {
  CircleCheck,
  CircleDot,
  EyeOff,
  FileCode2,
  GitMerge,
  GitPullRequest,
  MessageSquare,
} from "lucide-react";
import { DEFAULT_WEIGHTS, type ScoreKey } from "@/domain/score";

/* Static, illustrative mock-ups of FirstPR screens for the landing page. Every mock is labelled "Example". */

// noRecentClaim has weight 0 in the app, so it is left out.
const SIGNALS: [keyof typeof EXAMPLE_POINTS, string][] = [
  ["newcomerMergeRate", "Newcomer merge rate"],
  ["responseTime", "Maintainer response time"],
  ["repoActivity", "Repo activity"],
  ["issueFreshness", "Issue freshness"],
  ["communityFiles", "Community files"],
];

// Example points per signal, out of the app's real weights (sum shown as the score).
const EXAMPLE_POINTS: Record<Exclude<ScoreKey, "noRecentClaim">, number> = {
  issueFreshness: 33,
  responseTime: 22,
  newcomerMergeRate: 21,
  communityFiles: 10,
  repoActivity: 6,
};
const EXAMPLE_SCORE = Object.values(EXAMPLE_POINTS).reduce((a, b) => a + b, 0);

function MockHeader({ label, right }: { label: string; right?: string }) {
  return (
    <div className="flex items-center justify-between gap-3 border-b border-line pb-3">
      <span className="kicker kicker-dot">{label}</span>
      {right && (
        <span className="font-mono text-[0.65rem] tracking-[0.14em] text-muted uppercase">{right}</span>
      )}
    </div>
  );
}

function Bar({ value, max, tone = "bg-brand" }: { value: number; max: number; tone?: string }) {
  return (
    <span className="block h-1.5 w-full overflow-hidden rounded-full bg-surface-2">
      <span className={`block h-full rounded-full ${tone}`} style={{ width: `${(value / max) * 100}%` }} />
    </span>
  );
}

/** Hero product mock: an issue card with its Merge Likelihood score and breakdown. */
export function IssueMock() {
  return (
    <figure className="mock relative mx-auto w-full max-w-2xl p-0 text-left shadow-card-hover">
      <figcaption className="sr-only">
        Example FirstPR issue card with a Merge Likelihood score of {EXAMPLE_SCORE} and its breakdown
      </figcaption>
      <div className="flex items-center justify-between gap-3 border-b border-line px-5 py-3">
        <span className="kicker kicker-dot">Example issue card</span>
        <span className="font-mono text-[0.65rem] tracking-[0.14em] text-muted uppercase">example</span>
      </div>
      <div className="space-y-5 p-5 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-4 sm:flex-nowrap">
          <div className="min-w-0 space-y-1.5">
            <p className="font-mono text-xs text-muted">example-org/markdown-kit · #214</p>
            <p className="text-lg font-semibold text-balance text-ink sm:text-xl">
              Table parser drops the last row when the file has no trailing newline
            </p>
            <div className="flex flex-wrap gap-1.5 pt-1">
              <span className="badge bg-brand-weak text-brand-ink">good first issue</span>
              <span className="badge bg-surface-2 text-body">bug</span>
              <span className="badge bg-surface-2 text-body">TypeScript</span>
              <span className="badge bg-emerald-50 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300">
                <CircleCheck className="size-3" aria-hidden="true" /> unclaimed
              </span>
            </div>
          </div>
          <div className="shrink-0 rounded-control border border-line bg-surface-2 px-4 py-2.5 text-center">
            <p className="font-mono text-[0.6rem] tracking-[0.14em] text-muted uppercase">Merge likelihood</p>
            <p className="text-3xl font-bold text-emerald-700 tabular-nums dark:text-emerald-300">
              {EXAMPLE_SCORE}
              <span className="text-sm font-medium text-muted">/100</span>
            </p>
          </div>
        </div>
        <div className="space-y-2.5">
          <p className="font-mono text-[0.65rem] tracking-[0.14em] text-muted uppercase">Score breakdown</p>
          {SIGNALS.map(([key, label]) => (
            <div
              key={key}
              className="grid grid-cols-[minmax(0,9.5rem)_1fr_3.5rem] items-center gap-3 text-xs"
            >
              <span className="truncate text-body">{label}</span>
              <Bar value={EXAMPLE_POINTS[key]} max={DEFAULT_WEIGHTS[key]} />
              <span className="text-right font-mono text-muted tabular-nums">
                {EXAMPLE_POINTS[key]}/{DEFAULT_WEIGHTS[key]}
              </span>
            </div>
          ))}
        </div>
      </div>
    </figure>
  );
}

/** Feature 1: the real weights each signal carries. */
export function WeightsMock() {
  const max = Math.max(...SIGNALS.map(([k]) => DEFAULT_WEIGHTS[k]));
  return (
    <div className="mock space-y-3">
      <MockHeader label="Score weights" right="out of 100" />
      {SIGNALS.map(([key, label]) => (
        <div key={key} className="space-y-1">
          <div className="flex justify-between text-xs">
            <span className="text-body">{label}</span>
            <span className="font-mono text-muted tabular-nums">{DEFAULT_WEIGHTS[key]}</span>
          </div>
          <Bar value={DEFAULT_WEIGHTS[key]} max={max} tone="bg-teal" />
        </div>
      ))}
      <p className="pt-1 font-mono text-[0.65rem] tracking-[0.12em] text-balance text-muted uppercase">
        tuned on 70% · tested on 30%
      </p>
    </div>
  );
}

/** Feature 2: availability checks hide issues you can't take. */
export function LiveCheckMock() {
  const rows: [string, string, boolean][] = [
    ["#214 parser drops last row", "available", true],
    ["#209 add dark theme", "assigned", false],
    ["#203 fix CLI flag typo", "open PR linked", false],
    ["#187 docs: update install", "repo inactive 90d", false],
  ];
  return (
    <div className="mock space-y-2">
      <MockHeader label="Live check" right="example" />
      <ul className="space-y-1.5 pt-1">
        {rows.map(([title, status, ok]) => (
          <li
            key={title}
            className={`flex items-center justify-between gap-3 rounded-control px-3 py-2 text-xs ${ok ? "bg-brand-weak" : "bg-surface-2"}`}
          >
            <span
              className={`flex min-w-0 items-center gap-2 ${ok ? "text-ink" : "text-muted line-through"}`}
            >
              {ok ? (
                <CircleCheck className="size-3.5 shrink-0 text-brand-ink" aria-hidden="true" />
              ) : (
                <EyeOff className="size-3.5 shrink-0" aria-hidden="true" />
              )}
              <span className="truncate font-mono">{title}</span>
            </span>
            <span className={`shrink-0 font-mono ${ok ? "text-brand-ink" : "text-muted"}`}>{status}</span>
          </li>
        ))}
      </ul>
      <p className="pt-1 font-mono text-[0.65rem] tracking-[0.12em] text-balance text-muted uppercase">
        3 hidden · 1 shown · re-checked on open
      </p>
    </div>
  );
}

/** Feature 3: briefing points at files, never writes the fix. */
export function BriefingMock() {
  const files = ["src/table/parse.ts", "src/table/parse.test.ts", "CONTRIBUTING.md"];
  return (
    <div className="mock space-y-3">
      <MockHeader label="Briefing" right="example" />
      <p className="text-xs leading-relaxed text-body">
        The parser splits rows on <code className="font-mono text-ink">\n</code>, so a final row without one
        is never flushed.
      </p>
      <div>
        <p className="mb-1.5 font-mono text-[0.65rem] tracking-[0.14em] text-muted uppercase">
          Files to read
        </p>
        <ol className="space-y-1">
          {files.map((f, i) => (
            <li key={f} className="flex items-center gap-2 rounded-md bg-surface-2 px-2.5 py-1.5 text-xs">
              <span className="font-mono text-muted tabular-nums">{i + 1}</span>
              <FileCode2 className="size-3.5 text-cyan-ink" aria-hidden="true" />
              <span className="truncate font-mono text-ink">{f}</span>
            </li>
          ))}
        </ol>
      </div>
      <p className="rounded-md border border-dashed border-line-strong px-2.5 py-1.5 font-mono text-[0.65rem] tracking-[0.12em] text-muted uppercase">
        fix: written by you
      </p>
    </div>
  );
}

/** Feature 4: dashboard of your PRs and saved issues. */
export function TrackerMock() {
  const rows = [
    {
      icon: GitMerge,
      title: "markdown-kit #221",
      status: "merged",
      tone: "text-emerald-700 dark:text-emerald-300",
    },
    {
      icon: MessageSquare,
      title: "tiny-cli #88",
      status: "changes requested",
      tone: "text-amber-700 dark:text-amber-300",
    },
    { icon: GitPullRequest, title: "docs-site #430", status: "awaiting review", tone: "text-brand-ink" },
    { icon: CircleDot, title: "saved: #214", status: "claimed · no PR yet", tone: "text-muted" },
  ];
  return (
    <div className="mock space-y-2">
      <MockHeader label="Your PRs" right="example" />
      <ul className="divide-y divide-line">
        {rows.map(({ icon: Icon, title, status, tone }) => (
          <li key={title} className="flex items-center justify-between gap-3 py-2 text-xs">
            <span className="flex min-w-0 items-center gap-2 text-ink">
              <Icon className={`size-3.5 shrink-0 ${tone}`} aria-hidden="true" />
              <span className="truncate font-mono">{title}</span>
            </span>
            <span className={`shrink-0 font-mono ${tone}`}>{status}</span>
          </li>
        ))}
      </ul>
      <p className="pt-1 font-mono text-[0.65rem] tracking-[0.12em] text-balance text-muted uppercase">
        watchlist · 10 repos · weekly
      </p>
    </div>
  );
}
