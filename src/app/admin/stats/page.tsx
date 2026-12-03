import { notFound } from "next/navigation";
import { getContainer } from "@/container";
import { adminLogins } from "@/lib/config";
import { pct } from "@/lib/format";
import { pageUser } from "../../session";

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
    <div className="mx-auto max-w-2xl space-y-6">
      <h1 className="text-2xl font-bold">Funnel</h1>
      <table className="card w-full text-left">
        <thead>
          <tr>
            <th className="py-1">Step</th>
            <th>Users</th>
            <th>Of previous</th>
          </tr>
        </thead>
        <tbody>
          {steps.map(([label, n], i) => {
            const prev = i === 0 ? null : (steps[i - 1] as [string, number])[1];
            return (
              <tr key={label} className="border-t border-zinc-100 dark:border-zinc-800">
                <td className="py-1">{label}</td>
                <td className="tabular-nums">{n}</td>
                <td className="tabular-nums">{prev ? `${Math.round((n / prev) * 100)}%` : "–"}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <ul className="card space-y-1 text-sm">
        <li>Weekly active users: {f.weeklyActive}</li>
        <li>Users who generated a briefing: {f.briefed}</li>
        <li>Issue cards shown: {f.issuesShown}</li>
        <li>
          Briefing file feedback: {f.feedbackUp} 👍 / {f.feedbackDown} 👎
          {fb ? ` (${Math.round((f.feedbackUp / fb) * 100)}% right files)` : ""}
        </li>
      </ul>
      <h2 className="text-xl font-semibold">Does the score predict merges?</h2>
      <ul className="card space-y-1 text-sm">
        <li>Median score of saved issues: {f.medianSavedScore ?? "–"}</li>
        <li>
          Median score when the PR was merged: {f.medianScoreMerged ?? "–"} · when it was closed unmerged:{" "}
          {f.medianScoreNotMerged ?? "–"}
        </li>
        <li>Merge rate of saved issues that got a PR: {pct(f.savedWithPrMergeRate)}</li>
      </ul>
      <h2 className="text-xl font-semibold">Maintainer health</h2>
      <ul className="card space-y-1 text-sm">
        <li>Claims abandoned without a PR: {pct(f.claimsAbandonedShare)} (target: falling)</li>
        <li>
          Most FirstPR users who saved one issue in the last 7 days: {f.maxSavesPerIssueLast7d} (target: at
          most 3)
        </li>
      </ul>
    </div>
  );
}
