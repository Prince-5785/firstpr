import { notFound } from "next/navigation";
import { ScoreBreakdown } from "@/components/ScoreBreakdown";
import { BRIEF, ISSUE_FIXTURES, PR_GROUPS, SAVED } from "./fixtures";
import { PreviewCards, PreviewChips } from "./Interactive";

export const metadata = { title: "Styleguide", robots: { index: false } };

const SWATCHES = [
  ["bg", "bg-bg"],
  ["surface", "bg-surface"],
  ["surface-2", "bg-surface-2"],
  ["ink", "bg-ink"],
  ["body", "bg-body"],
  ["muted", "bg-muted"],
  ["line", "bg-line"],
  ["brand", "bg-brand"],
  ["brand-ink", "bg-brand-ink"],
  ["brand-weak", "bg-brand-weak"],
  ["cyan", "bg-cyan"],
  ["teal", "bg-teal"],
];

function Block({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="space-y-4">
      <h2 className="kicker kicker-dot">{title}</h2>
      {children}
    </section>
  );
}

function Skeleton({ rows }: { rows: number }) {
  return (
    <div className="card space-y-3" aria-hidden="true">
      <div className="skeleton h-4 w-1/3 rounded-control" />
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="skeleton h-3 w-full rounded-control" />
      ))}
    </div>
  );
}

/** Dev-only styleguide. Static fixtures, no auth, no API calls. 404s in production. */
export default function PreviewPage() {
  if (process.env.NODE_ENV === "production") notFound();
  return (
    <div className="space-y-12">
      <header className="space-y-2">
        <h1 className="text-balance text-3xl font-bold text-ink">Styleguide</h1>
        <p className="text-muted">Fixture data only. Hidden in production.</p>
      </header>

      <Block title="Tokens">
        <div className="grid grid-cols-3 gap-3 sm:grid-cols-4 lg:grid-cols-6">
          {SWATCHES.map(([name, cls]) => (
            <div key={name} className="space-y-1">
              <div className={`h-12 rounded-control border border-line ${cls}`} />
              <p className="font-mono text-xs text-muted">{name}</p>
            </div>
          ))}
        </div>
        <div className="card space-y-1">
          <p className="text-4xl font-bold text-ink">Heading 4xl</p>
          <p className="text-2xl font-semibold text-ink">Heading 2xl</p>
          <p className="text-lg text-body">Lead paragraph, text-lg in body colour.</p>
          <p className="text-body">Body text. The quick brown fox jumps over the lazy dog.</p>
          <p className="text-sm text-muted">Small muted text, 1234567890</p>
          <p className="font-mono text-xs text-muted tabular-nums">font-mono 0123456789 · 86 / 100</p>
          <p className="text-brand-ink">Link text in brand-ink</p>
          <p className="grad-text text-3xl font-bold">Gradient heading</p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <button className="btn-primary">btn-primary</button>
          <button className="btn-primary" disabled>
            disabled
          </button>
          <button className="btn-ghost">btn-ghost</button>
          <button className="btn-ghost" disabled>
            disabled
          </button>
          <div className="section-blue rounded-card p-4">
            <button className="btn-pill">btn-pill</button>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <span className="badge bg-brand-weak text-brand-ink">brand</span>
          <span className="badge bg-surface-2 text-body">neutral</span>
          <span className="badge bg-emerald-100 text-emerald-800 dark:bg-emerald-900 dark:text-emerald-200">
            success
          </span>
          <span className="badge bg-amber-100 text-amber-800 dark:bg-amber-900 dark:text-amber-200">
            warn
          </span>
          <span className="badge bg-red-100 text-red-800 dark:bg-red-900 dark:text-red-200">danger</span>
        </div>
        <div className="grid gap-3 sm:grid-cols-3">
          <input className="input" placeholder="Text input" aria-label="Text input" />
          <input className="input" defaultValue="With value" aria-label="Filled input" />
          <select className="input" aria-label="Select">
            <option>Select</option>
          </select>
        </div>
      </Block>

      <Block title="IssueCard">
        <PreviewCards />
      </Block>

      <Block title="ScoreBreakdown">
        <div className="card flex flex-wrap items-start gap-6">
          {ISSUE_FIXTURES.map((c) => (
            <ScoreBreakdown key={c.url} score={c.score} parts={c.scoreParts} />
          ))}
        </div>
      </Block>

      <Block title="Briefing view">
        <div className="space-y-4">
          <header className="space-y-1">
            <p className="text-sm text-muted">
              {BRIEF.repo} #{BRIEF.number}
            </p>
            <h3 className="text-2xl font-bold text-ink">{BRIEF.title}</h3>
            <p className="rounded-control bg-surface-2 p-2 text-xs text-body">
              AI-generated, verify before acting. Model preview · fresh · generated just now · 9 briefings
              left today
            </p>
          </header>
          <section className="card">
            <h4 className="mb-2 font-semibold text-ink">What is being asked</h4>
            <p>{BRIEF.summary}</p>
          </section>
          <section className="card">
            <h4 className="mb-2 font-semibold text-ink">Files to look at</h4>
            <ul className="space-y-2">
              {BRIEF.files.map((f) => (
                <li key={f.path}>
                  <span className="font-mono text-sm text-brand-ink">{f.path}</span>
                  <p className="text-sm text-muted">{f.why}</p>
                </li>
              ))}
            </ul>
          </section>
          <section className="card">
            <h4 className="mb-2 font-semibold text-ink">Set up the project</h4>
            <ol className="list-decimal space-y-1 pl-5 text-sm">
              {BRIEF.setup.map((s) => (
                <li key={s}>
                  <code>{s}</code>
                </li>
              ))}
            </ol>
          </section>
          <section className="card">
            <h4 className="mb-2 font-semibold text-ink">Draft claim comment</h4>
            <pre className="whitespace-pre-wrap rounded-control bg-surface-2 p-3 text-sm">{BRIEF.claim}</pre>
            <button className="btn-ghost mt-2">Copy</button>
          </section>
        </div>
      </Block>

      <Block title="Dashboard rows">
        <ul className="space-y-2">
          {SAVED.map((s) => (
            <li key={s.title} className="card flex flex-wrap items-center gap-3">
              <div className="min-w-0 flex-1">
                <p className="text-xs text-muted">
                  {s.repo} · {s.status}
                </p>
                <p className="font-medium text-ink">{s.title}</p>
                {s.pr && <p className="text-xs text-brand-ink">Your PR {s.pr}</p>}
              </div>
              <button className="btn-ghost">Brief</button>
              <button className="btn-ghost">Archive</button>
            </li>
          ))}
        </ul>
        <div className="grid gap-4 md:grid-cols-2">
          {PR_GROUPS.map(([label, prs]) => (
            <div key={label} className="card">
              <h3 className="mb-2 font-semibold text-ink">
                {label} ({prs.length})
              </h3>
              <ul className="space-y-2 text-sm">
                {prs.map((p) => (
                  <li key={p.title}>
                    {p.title}
                    <span className="text-muted">
                      {" "}
                      · {p.repo} · updated {p.when}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </Block>

      <Block title="Watchlist">
        <div className="card space-y-3">
          <h3 className="font-semibold text-ink">Followed repos (2/10)</h3>
          <ul className="space-y-1">
            {["acme/widgets", "acme/parser"].map((r) => (
              <li key={r} className="flex items-center gap-2 text-sm">
                <span className="flex-1">{r}</span>
                <button className="btn-ghost" aria-label={`Unfollow ${r}`}>
                  Remove
                </button>
              </li>
            ))}
          </ul>
          <div className="flex gap-2">
            <input className="input flex-1" placeholder="owner/repo" aria-label="Repository" />
            <button className="btn-primary">Follow</button>
          </div>
        </div>
      </Block>

      <Block title="Onboarding form">
        <div className="card space-y-5">
          <PreviewChips />
          <div className="space-y-1">
            <label htmlFor="pv-difficulty" className="block text-sm font-medium">
              Preferred difficulty
            </label>
            <select id="pv-difficulty" className="input">
              <option>Any</option>
            </select>
          </div>
          <button className="btn-primary">Show me issues</button>
        </div>
      </Block>

      <Block title="Loading skeletons">
        <div className="grid gap-4 md:grid-cols-2">
          <Skeleton rows={3} />
          <Skeleton rows={2} />
        </div>
        <p aria-live="polite" className="text-muted">
          Reading your GitHub profile…
        </p>
      </Block>

      <Block title="Empty states">
        <p className="card text-sm">Nothing saved yet. Find an issue.</p>
        <p className="card text-sm text-muted">Add at least one language.</p>
      </Block>

      <Block title="Error state">
        <p role="alert" className="card text-red-700 dark:text-red-300">
          GitHub rate limit reached. Try again in a few minutes.
        </p>
      </Block>
    </div>
  );
}
