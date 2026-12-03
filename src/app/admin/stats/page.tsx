import { notFound } from "next/navigation";
import { getContainer } from "@/container";
import { adminLogins } from "@/lib/config";
import { pct } from "@/lib/format";
import { pageUser } from "../../session";

function Stat({ label, value }: { label: string; value: string | number }) {
  return (
    <div className="card">
      <dt className="kicker">{label}</dt>
      <dd className="mt-2 text-2xl font-bold text-ink tabular-nums">{value}</dd>
    </div>
  );
}

export const dynamic = "force-dynamic";

/** Owner-only funnel (PROOF_PLAN §3): sign-ups → saved → claimed → opened PR → merged. */
export default async function AdminStatsPage() {
  const c = await getContainer();
  const user = await pageUser();
  if (!user || !adminLogins(c.config).has(user.login.toLowerCase())) notFound();
  const f = await c.services.admin.funnel();
  const steps: [string, number][] = [
    ["Signed up", f.signUps],
    ["Saved an issue", f.saved],
    ["Claimed", f.claimed],
    ["Opened a PR", f.prOpened],
    ["Merged", f.merged],
  ];
  const fb = f.feedbackUp + f.feedbackDown;
  return (
    <div className="mx-auto max-w-2xl space-y-8">
      <header>
        <p className="kicker kicker-dot">Admin</p>
        <h1 className="mt-3 text-3xl font-bold tracking-tight text-balance text-ink">Funnel</h1>
        <p className="mt-2 text-muted">Sign-ups to merged pull requests.</p>
      </header>
      <div className="card overflow-x-auto p-0">
        <table className="w-full text-left text-sm">
          <thead>
            <tr className="font-mono text-xs tracking-[0.12em] text-muted uppercase">
              <th scope="col" className="px-4 py-3 font-medium">
                Step
              </th>
              <th scope="col" className="px-4 py-3 font-medium">
                Users
              </th>
              <th scope="col" className="px-4 py-3 font-medium">
                Of previous
              </th>
            </tr>
          </thead>
          <tbody>
            {steps.map(([label, n], i) => {
              const prev = i === 0 ? null : (steps[i - 1] as [string, number])[1];
              return (
                <tr key={label} className="border-t border-line">
                  <td className="px-4 py-2.5 text-ink">{label}</td>
                  <td className="px-4 py-2.5 tabular-nums">{n}</td>
                  <td className="px-4 py-2.5 tabular-nums">
                    {prev ? `${Math.round((n / prev) * 100)}%` : "–"}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <dl className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <Stat label="Weekly active users" value={f.weeklyActive} />
        <Stat label="Generated a briefing" value={f.briefed} />
        <Stat label="Issue cards shown" value={f.issuesShown} />
      </dl>
      <p className="card text-sm">
        Briefing file feedback: <span className="tabular-nums">{f.feedbackUp}</span> up /{" "}
        <span className="tabular-nums">{f.feedbackDown}</span> down
        {fb ? (
          <span className="tabular-nums">{` (${Math.round((f.feedbackUp / fb) * 100)}% right files)`}</span>
        ) : (
          ""
        )}
      </p>
      <section className="space-y-3">
        <h2 className="kicker">Does the score predict merges?</h2>
        <ul className="card space-y-1 text-sm tabular-nums">
          <li>Median score of saved issues: {f.medianSavedScore ?? "–"}</li>
          <li>
            Median score when the PR was merged: {f.medianScoreMerged ?? "–"} · when it was closed unmerged:{" "}
            {f.medianScoreNotMerged ?? "–"}
          </li>
          <li>Merge rate of saved issues that got a PR: {pct(f.savedWithPrMergeRate)}</li>
        </ul>
      </section>
      <section className="space-y-3">
        <h2 className="kicker">Maintainer health</h2>
        <ul className="card space-y-1 text-sm tabular-nums">
          <li>Claims abandoned without a PR: {pct(f.claimsAbandonedShare)} (target: falling)</li>
          <li>
            Most FirstPR users who saved one issue in the last 7 days: {f.maxSavesPerIssueLast7d} (target: at
            most 3)
          </li>
        </ul>
      </section>
    </div>
  );
}
