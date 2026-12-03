import { mapLimit, type Clock } from "../lib/async";
import { badRequest, notFound } from "../lib/errors";
import type { GitHubClient } from "../lib/github/client";
import type { GhIssue, GhReview, GhSearchResult } from "../lib/github/types";
import {
  groupPrs,
  latestReviewStates,
  needsClaimReminder,
  prReferencesIssue,
  type PrGroup,
  type PrSummary,
} from "../domain/prs";
import { parseIssueUrl, repoFromApiUrl } from "../domain/urls";
import { computeScore, daysBetween } from "../domain/score";
import type { EventsRepo, ImpressionsRepo } from "../repositories/misc";
import type { RepoStatsRepo } from "../repositories/repoStats";
import type { SavedIssue, SavedIssuesRepo, SavedStatus } from "../repositories/savedIssues";
import type { User } from "../repositories/users";
import type { IssueSignalsService, IssueStatus } from "./issueSignals";

export interface SavedIssueView extends SavedIssue {
  claimReminder: boolean;
}

export interface Dashboard {
  prs: Record<PrGroup, PrSummary[]>;
  saved: SavedIssueView[];
}

const ACTIVE: SavedStatus[] = ["saved", "claimed", "pr_open"];
const USER_SETTABLE: SavedStatus[] = ["saved", "claimed", "archived"];

export class TrackerService {
  constructor(
    private readonly saved: SavedIssuesRepo,
    private readonly impressions: ImpressionsRepo,
    private readonly events: EventsRepo,
    private readonly signals: IssueSignalsService,
    private readonly repoStats: RepoStatsRepo,
    private readonly clock: Clock,
  ) {}

  /** The issue's score at the moment it is saved, for the SPEC §12 "does the score predict merges?" metric. */
  private async scoreNow(status: IssueStatus, repo: string, now: Date): Promise<number | null> {
    const s = await this.repoStats.get(repo);
    if (!s) return null;
    return computeScore({
      newcomerMergeRate: s.newcomerMergeRate,
      newcomerSample: s.newcomerPrSample,
      medianFirstResponseHours: s.medianFirstResponseHours,
      daysSinceRepoActivity: s.pushedAt ? daysBetween(s.pushedAt, now) : null,
      daysSinceIssueActivity: daysBetween(status.signals.lastCommentAt ?? status.updatedAt, now),
      hasContributing: s.hasContributing,
      hasLicense: s.hasLicense,
      hasCodeOfConduct: s.hasCoc,
      recentClaim: status.signals.recentClaim,
    }).score;
  }

  async userPrs(user: User, gh: GitHubClient): Promise<PrSummary[]> {
    const q = encodeURIComponent(`is:pr author:${user.login}`);
    const res = await gh.getOrNull<GhSearchResult<GhIssue>>(
      `/search/issues?q=${q}&sort=updated&order=desc&per_page=50`,
    );
    const prs: PrSummary[] = (res?.items ?? []).map((i) => ({
      url: i.html_url,
      repo: repoFromApiUrl(i.repository_url),
      number: i.number,
      title: i.title,
      state: i.state,
      mergedAt: i.pull_request?.merged_at ?? null,
      updatedAt: i.updated_at,
      body: i.body ?? "",
    }));
    // Review state only matters for open PRs ("changes requested").
    await mapLimit(prs.filter((p) => p.state === "open").slice(0, 15), 5, async (pr) => {
      const reviews =
        (await gh.getOrNull<GhReview[]>(`/repos/${pr.repo}/pulls/${pr.number}/reviews?per_page=100`)) ?? [];
      pr.reviewStates = latestReviewStates(reviews);
      pr.reviewUrl = [...reviews].reverse().find((r) => r.state === "CHANGES_REQUESTED")?.html_url ?? null;
    });
    return prs;
  }

  /** Auto-detects PR opened / merged / closed for saved issues and records funnel events on transitions. */
  async syncSaved(user: User, prs: PrSummary[]): Promise<SavedIssue[]> {
    const now = this.clock.now();
    const list = await this.saved.list(user.id);
    for (const s of list) {
      if (!ACTIVE.includes(s.status)) continue;
      const ref = parseIssueUrl(s.issueUrl);
      if (!ref) continue;
      const matching = prs.filter((p) => prReferencesIssue(p, ref.fullName, ref.number));
      if (matching.length === 0) continue;
      const pr =
        matching.find((p) => p.mergedAt) ??
        matching.find((p) => p.state === "open") ??
        (matching[0] as PrSummary);
      const next: SavedStatus = pr.mergedAt ? "merged" : pr.state === "open" ? "pr_open" : "closed";
      if (next === s.status) continue;
      if (s.status !== "pr_open" && (next === "pr_open" || next === "merged"))
        await this.events.record(user.id, "pr_opened", s.issueUrl, now);
      if (next === "merged") await this.events.record(user.id, "merged", s.issueUrl, now);
      Object.assign(s, await this.saved.setStatus(user.id, s.issueUrl, next, now, pr.url));
    }
    return list;
  }

  async dashboard(user: User, gh: GitHubClient): Promise<Dashboard> {
    const prs = await this.userPrs(user, gh);
    const saved = await this.syncSaved(user, prs);
    const now = this.clock.now();
    return {
      prs: groupPrs(prs),
      saved: saved.map((s) => ({ ...s, claimReminder: needsClaimReminder(s.status, s.claimedAt, now) })),
    };
  }

  /** Save from the finder: live re-check first, so a taken issue is never saved (SPEC F2). */
  async save(user: User, gh: GitHubClient, url: string): Promise<{ saved: boolean; status: IssueStatus }> {
    const ref = parseIssueUrl(url);
    if (!ref) throw badRequest("Invalid issue URL");
    const status = await this.signals.check(gh, ref.url);
    if (!status) throw notFound("Issue not found");
    if (!status.available) return { saved: false, status };
    const now = this.clock.now();
    const inserted = await this.saved.save(
      user.id,
      ref.url,
      ref.fullName,
      status.title,
      now,
      await this.scoreNow(status, ref.fullName, now),
    );
    if (inserted) {
      await this.impressions.record(user.id, [ref.url], "saved", now);
      await this.events.record(user.id, "saved", ref.url, now);
    }
    return { saved: true, status };
  }

  async setStatus(user: User, url: string, status: SavedStatus): Promise<SavedIssue> {
    if (!USER_SETTABLE.includes(status))
      throw badRequest(`Status must be one of ${USER_SETTABLE.join(", ")}`);
    const ref = parseIssueUrl(url);
    if (!ref) throw badRequest("Invalid issue URL");
    const before = await this.saved.get(user.id, ref.url);
    if (!before) throw notFound("Issue is not in your saved list");
    const now = this.clock.now();
    const after = await this.saved.setStatus(user.id, ref.url, status, now);
    if (status === "claimed" && before.status !== "claimed")
      await this.events.record(user.id, "claimed", ref.url, now);
    return after as SavedIssue;
  }

  async remove(user: User, url: string): Promise<void> {
    const ref = parseIssueUrl(url);
    if (!ref) throw badRequest("Invalid issue URL");
    if (!(await this.saved.remove(user.id, ref.url))) throw notFound("Issue is not in your saved list");
  }
}
