import { computeScore, daysBetween } from "@/domain/score";
import { isRepoFullName } from "@/domain/urls";
import { badRequest, notFound } from "@/lib/errors";
import { json, requireUser, route } from "@/lib/http";
import { repoHiddenReason } from "@/services/repoStats";

export const dynamic = "force-dynamic";

/** Cached repo stats + repo-level score parts. Computes on demand (lazy fill for "score pending" cards). */
export const GET = route<{ owner: string; repo: string }>(async (_req, { c, params }) => {
  const { gh } = await requireUser(c);
  const name = `${params.owner}/${params.repo}`;
  if (!isRepoFullName(name)) throw badRequest("Invalid repository name");
  const stats = (await c.services.repoStats.getOrCompute(gh, [name], 1)).get(name.toLowerCase());
  if (!stats) throw notFound("Repository not found");
  const now = c.clock.now();
  const { score, parts } = computeScore({
    newcomerMergeRate: stats.newcomerMergeRate,
    newcomerSample: stats.newcomerPrSample,
    medianFirstResponseHours: stats.medianFirstResponseHours,
    daysSinceRepoActivity: stats.pushedAt ? daysBetween(stats.pushedAt, now) : null,
    daysSinceIssueActivity: null,
    hasContributing: stats.hasContributing,
    hasLicense: stats.hasLicense,
    hasCodeOfConduct: stats.hasCoc,
    recentClaim: false,
  });
  return json({ stats, hiddenReason: repoHiddenReason(stats, now), repoScore: score, parts });
});
