import { ArrowRight, Lock, ShieldCheck, UserRound } from "lucide-react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { signIn } from "@/auth";
import type { BacktestResults } from "@/backtest/analyze";
import { LogoMark } from "@/components/Logo";
import { BriefingMock, IssueMock, LiveCheckMock, TrackerMock, WeightsMock } from "@/components/landing/mocks";
import results from "../../data/backtest-results.json";
import { pageUser } from "./session";

const r = results as unknown as BacktestResults;
const pct = (x: number | null) => (x === null ? "–" : `${Math.round(x * 100)}%`);
const num = (x: number) => x.toLocaleString("en-US");
const bands = r.test.appWeights.bands;
const top = bands[bands.length - 1];
const bottom = bands[0];
// Briefing eval: hit@3 across the last three Gemini runs on 50 test issues (docs/EVAL.md, 2026-12-02).
const BRIEF_HIT3 = { low: 76, high: 80, cases: 50 };

async function signInAction() {
  "use server";
  await signIn("github", { redirectTo: "/onboarding" });
}

function Cta() {
  return (
    <div className="flex flex-col items-center gap-3">
      <form action={signInAction}>
        <button className="btn-pill" type="submit">
          Sign in with GitHub
        </button>
      </form>
      <p className="font-mono text-[0.7rem] tracking-[0.08em] text-muted">read-only · never writes code</p>
    </div>
  );
}

function Shapes() {
  return (
    <div aria-hidden="true" className="pointer-events-none absolute inset-0 -z-10 overflow-hidden">
      <div className="absolute top-0 left-1/2 h-80 w-[44rem] max-w-full -translate-x-1/2 rounded-full bg-brand/10 blur-3xl" />
      {[18, 30, 42].map((s) => (
        <div
          key={s}
          className={`absolute top-[26rem] left-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full border border-teal/15 ${s > 20 ? "hidden sm:block" : ""}`}
          style={{ width: `${s}rem`, height: `${s}rem` }}
        />
      ))}
      <div className="absolute top-[22rem] -left-6 h-16 w-32 rounded-t-full bg-cyan/10 sm:left-[4%] lg:h-20 lg:w-40" />
      <div className="absolute top-40 right-[6%] size-4 rounded-full bg-teal/30 motion-safe:animate-pulse" />
      <div className="absolute top-[34rem] right-[10%] size-6 rotate-45 rounded-sm bg-cyan/15" />
      <div className="absolute top-[30rem] left-[14%] size-2 rounded-full bg-teal/40" />
    </div>
  );
}

const FEATURES = [
  {
    mock: <WeightsMock />,
    title: "A score you can take apart",
    body: "Merge Likelihood weighs how often newcomers get merged, how fast maintainers reply and how fresh the issue is. Open any score to see every point.",
  },
  {
    mock: <LiveCheckMock />,
    title: "Only issues you can still take",
    body: "Assigned issues, issues with an open PR, dead repos and repos that close outside PRs are hidden before you see them.",
  },
  {
    mock: <BriefingMock />,
    title: "A briefing, not a patch",
    body: "Plain-English summary, the files to read, setup steps and questions for the maintainer. File paths are checked against the repo. The fix stays yours.",
  },
  {
    mock: <TrackerMock />,
    title: "Follow every PR to merge",
    body: "A dashboard tracks your open PRs and saved issues with reminders, and a watchlist of up to 10 repos sends a weekly digest.",
  },
];

const FLOW = [
  { icon: Lock, title: "GitHub", sub: "read-only access", caption: "public issue data" },
  { icon: null, title: "FirstPR", sub: "checks · scores · briefs", caption: "scores + briefing" },
  { icon: UserRound, title: "You", sub: "you write the code", caption: "you write the code" },
];

export default async function Home() {
  const user = await pageUser().catch(() => null);
  if (user) redirect(user.onboarded ? "/issues" : "/onboarding");
  if (!top || !bottom) throw new Error("data/backtest-results.json has no score bands");

  const proof = [
    {
      big: pct(top.rate),
      vs: `vs ${pct(bottom.rate)}`,
      label: "top-third scores merged",
      body: `Of held-out issues scored ${top.label}, ${pct(top.rate)} were fixed by a newcomer's PR. In the bottom third (${bottom.label}), ${pct(bottom.rate)}.`,
    },
    {
      big: r.test.appWeights.auc?.toFixed(3) ?? "–",
      vs: `vs ${r.test.starsAuc?.toFixed(3) ?? "–"}`,
      label: "AUC, score vs stars alone",
      body: "How well the score ranks merged above unmerged issues (0.5 is a coin flip). Ranking by stars alone does worse.",
    },
    {
      big: `${BRIEF_HIT3.low}–${BRIEF_HIT3.high}%`,
      vs: `of ${BRIEF_HIT3.cases}`,
      label: "briefings hit the right file",
      body: `On ${BRIEF_HIT3.cases} already-fixed test issues, a file the real fix changed was in the briefing's top 3.`,
    },
  ];

  return (
    <div className="-mt-8">
      {/* Hero */}
      <section className="full-bleed relative isolate overflow-hidden pt-16 pb-20 sm:pt-24">
        <Shapes />
        <div className="container-page text-center">
          <h1 className="font-bold tracking-tight break-words">
            <span className="block text-5xl leading-[0.95] text-brand uppercase sm:text-7xl lg:text-8xl">
              Get merged
            </span>
            <span className="mt-2 block text-3xl text-body sm:text-5xl lg:text-6xl">on your first PR</span>
          </h1>
          <p className="mx-auto mt-6 max-w-2xl text-base text-balance text-muted sm:text-lg">
            Open-source issues ranked by how likely a newcomer&apos;s PR is to land.
          </p>
          <div className="mt-8">
            <Cta />
          </div>
          <div className="mt-16 sm:mt-20">
            <IssueMock />
          </div>
        </div>
      </section>

      {/* Stacked feature headline */}
      <section aria-labelledby="features" className="full-bleed py-16 sm:py-24">
        <div className="container-page">
          <h2
            id="features"
            className="text-4xl leading-[1.08] font-bold tracking-tight sm:text-6xl lg:text-7xl"
          >
            <span className="grad-text block">Merge Likelihood</span>
            <span className="grad-text block">Live availability</span>
            <span className="block text-ink">File-by-file briefings</span>
          </h2>
          <p className="mt-8 font-mono text-xs tracking-[0.2em] text-muted uppercase tabular-nums sm:text-sm">
            {num(r.totals.issues)} issues backtested · {num(r.totals.repos)} repos
          </p>

          <div className="mt-14 grid gap-x-10 gap-y-16 md:grid-cols-2 md:grid-rows-[repeat(4,auto)]">
            {FEATURES.map((f) => (
              <article key={f.title} className="row-span-2 grid grid-rows-subgrid gap-y-5">
                <div className="[&>*]:h-full">{f.mock}</div>
                <div className="space-y-2">
                  <h3 className="text-xl font-semibold tracking-tight">{f.title}</h3>
                  <p className="max-w-prose text-sm leading-relaxed text-muted sm:text-base">{f.body}</p>
                </div>
              </article>
            ))}
          </div>
        </div>
      </section>

      {/* By design */}
      <section aria-labelledby="by-design" className="full-bleed section-blue py-20 sm:py-28">
        <div className="container-page grid items-center gap-14 lg:grid-cols-2">
          <div className="space-y-5">
            <h2 id="by-design" className="text-4xl leading-[1.05] font-bold tracking-tight sm:text-6xl">
              <span className="block text-brand">Read-only</span>
              <span className="block text-ink">by design</span>
            </h2>
            <p className="max-w-md text-base leading-relaxed text-body sm:text-lg">
              FirstPR reads public issue data and nothing else. It never pushes code, never comments for you,
              and never writes the fix. You learn the codebase; you open the PR.
            </p>
            <Link
              href="/guide#ai"
              className="inline-flex items-center gap-1.5 text-sm font-medium text-brand-ink hover:underline"
            >
              How we think about AI help <ArrowRight className="size-4" aria-hidden="true" />
            </Link>
          </div>

          <ol className="mx-auto flex w-full max-w-sm flex-col items-center" aria-label="How data flows">
            {FLOW.map(({ icon: Icon, title, sub, caption }, i) => (
              <li key={title} className="flex w-full flex-col items-center">
                <div className="flex w-full items-center gap-3 rounded-card border border-line bg-surface px-5 py-4 shadow-card">
                  {Icon ? (
                    <span className="grid size-9 place-items-center rounded-control bg-brand-weak text-brand-ink">
                      <Icon className="size-4.5" aria-hidden="true" />
                    </span>
                  ) : (
                    <LogoMark className="size-9" />
                  )}
                  <span>
                    <span className="block font-semibold text-ink">{title}</span>
                    <span className="block font-mono text-[0.7rem] text-muted">{sub}</span>
                  </span>
                </div>
                {i < FLOW.length - 1 && (
                  <div className="relative flex h-16 w-full justify-center">
                    <span className="absolute inset-y-0 left-1/2 w-px bg-brand/40" />
                    <span className="absolute top-1/2 left-1/2 ml-3 -translate-y-1/2 font-mono text-[0.7rem] whitespace-nowrap text-cyan-ink">
                      {caption}
                    </span>
                  </div>
                )}
              </li>
            ))}
          </ol>
        </div>
      </section>

      {/* Proof */}
      <section aria-labelledby="proof" className="full-bleed pt-20 pb-10 sm:pt-28 sm:pb-12">
        <div className="container-page">
          <p className="kicker kicker-dot">Backtested, not promised</p>
          <h2 id="proof" className="mt-4 max-w-3xl text-3xl font-bold tracking-tight sm:text-5xl">
            We checked the score against {num(r.totals.issues)} real issues
          </h2>
          <p className="mt-4 max-w-2xl text-muted">
            Beginner issues closed <span className="whitespace-nowrap">{r.window.from}</span> to{" "}
            <span className="whitespace-nowrap">{r.window.to}</span> across {num(r.totals.repos)} repos, each
            scored with only the data available when it was 3 days old. Numbers below are from the held-out{" "}
            {r.test.appWeights.issues} issues.
          </p>
          <div className="mt-12 grid gap-5 md:grid-cols-3">
            {proof.map((p) => (
              <div key={p.label} className="card flex flex-col">
                <p className="kicker">{p.label}</p>
                <p className="mt-4 flex items-baseline gap-2">
                  <span className="text-5xl font-bold tracking-tight whitespace-nowrap text-brand md:text-4xl lg:text-5xl tabular-nums">
                    {p.big}
                  </span>
                  <span className="font-mono text-sm whitespace-nowrap text-muted tabular-nums">{p.vs}</span>
                </p>
                <p className="mt-3 flex-1 text-sm leading-relaxed text-body">{p.body}</p>
                <Link
                  href="/how-it-works"
                  className="mt-5 inline-flex items-center gap-1 text-sm font-medium text-brand-ink hover:underline"
                >
                  See the method <ArrowRight className="size-3.5" aria-hidden="true" />
                </Link>
              </div>
            ))}
          </div>
          <div className="mt-20 flex flex-col items-center gap-6 rounded-card border border-line bg-surface px-6 py-12 text-center shadow-card">
            <ShieldCheck className="size-8 text-teal" aria-hidden="true" />
            <h2 className="max-w-xl text-2xl font-bold tracking-tight sm:text-3xl">
              Find an issue that will actually get merged
            </h2>
            <Cta />
          </div>
        </div>
      </section>
    </div>
  );
}
