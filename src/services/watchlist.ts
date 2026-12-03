import type { Clock } from "../lib/async";
import { signValue, verifySignature } from "../lib/crypto";
import { badRequest, notFound } from "../lib/errors";
import type { GitHubClient, GitHubFactory } from "../lib/github/client";
import type { GhIssue, GhRepo, GhSearchResult } from "../lib/github/types";
import type { Logger } from "../lib/logger";
import type { Mailer } from "../lib/mailer";
import { isRepoFullName, issueUrl, repoFromApiUrl } from "../domain/urls";
import { WatchlistRepo } from "../repositories/misc";
const WATCHLIST_MAX = WatchlistRepo.MAX;
import type { User, UsersRepo } from "../repositories/users";
import { BEGINNER_LABELS } from "./finder";
import { repoHiddenReason, type RepoStatsService } from "./repoStats";

export class WatchlistService {
  constructor(private readonly watchlist: WatchlistRepo) {}

  list(user: User): Promise<string[]> {
    return this.watchlist.list(user.id);
  }

  async add(user: User, gh: GitHubClient, repo: string): Promise<string[]> {
    const name = repo
      .trim()
      .replace(/^https:\/\/github\.com\//, "")
      .replace(/\/$/, "");
    if (!isRepoFullName(name)) throw badRequest("Use owner/repo");
    const meta = await gh.getOrNull<GhRepo>(`/repos/${name}`);
    if (!meta) throw notFound(`Repository ${name} not found`);
    if (!(await this.watchlist.add(user.id, meta.full_name)))
      throw badRequest(`You can follow up to ${WATCHLIST_MAX} repos`);
    return this.watchlist.list(user.id);
  }

  async remove(user: User, repo: string): Promise<string[]> {
    await this.watchlist.remove(user.id, repo);
    return this.watchlist.list(user.id);
  }
}

export interface DigestIssue {
  url: string;
  title: string;
  repo: string;
}

export function unsubscribeToken(userId: number, secret: string): string {
  return signValue(`unsub:${userId}`, secret);
}

export function verifyUnsubscribe(userId: number, token: string, secret: string): boolean {
  return verifySignature(`unsub:${userId}`, token, secret);
}

function escapeHtml(s: string): string {
  return s.replace(
    /[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] as string,
  );
}

export function renderDigest(
  issues: DigestIssue[],
  unsubscribeUrl: string,
  appUrl: string,
): { subject: string; html: string; text: string } {
  const subject = `${issues.length} new beginner issue${issues.length === 1 ? "" : "s"} in repos you follow`;
  const items = issues
    .map(
      (i) =>
        `<li><a href="${escapeHtml(i.url)}">${escapeHtml(i.title)}</a> <small>(${escapeHtml(i.repo)})</small> · <a href="${escapeHtml(`${appUrl}/brief?url=${encodeURIComponent(i.url)}`)}">Brief me</a></li>`,
    )
    .join("");
  const html = `<h2>${escapeHtml(subject)}</h2><ul>${items}</ul><p>Each issue passed FirstPR's filters when this email was sent. Check it is still free before you start.</p><p><a href="${escapeHtml(unsubscribeUrl)}">Unsubscribe</a></p>`;
  const text = `${subject}\n\n${issues.map((i) => `- ${i.title} (${i.repo})\n  ${i.url}`).join("\n")}\n\nUnsubscribe: ${unsubscribeUrl}`;
  return { subject, html, text };
}

/** Weekly watchlist digest (SPEC F7): new beginner issues from followed repos that pass the hard filters. */
export class DigestService {
  constructor(
    private readonly users: UsersRepo,
    private readonly watchlist: WatchlistRepo,
    private readonly repoStats: RepoStatsService,
    private readonly github: GitHubFactory,
    private readonly mailer: Mailer,
    private readonly clock: Clock,
    private readonly logger: Logger,
    private readonly opts: { appToken?: string; appUrl: string; secret: string },
  ) {}

  async newIssues(gh: GitHubClient, repos: string[], now: Date): Promise<DigestIssue[]> {
    const since = new Date(now.getTime() - 7 * 86_400_000).toISOString().slice(0, 10);
    const labels = BEGINNER_LABELS.map((l) => `"${l}"`).join(",");
    const q = encodeURIComponent(
      `is:issue is:open no:assignee -linked:pr label:${labels} created:>=${since} ${repos.map((r) => `repo:${r}`).join(" ")}`,
    );
    const res = await gh.getOrNull<GhSearchResult<GhIssue>>(
      `/search/issues?q=${q}&sort=created&order=desc&per_page=50`,
    );
    const items = (res?.items ?? []).filter((i) => !i.pull_request);
    const stats = await this.repoStats.getOrCompute(
      gh,
      items.map((i) => repoFromApiUrl(i.repository_url)),
      repos.length,
    );
    return items
      .filter((i) => {
        const s = stats.get(repoFromApiUrl(i.repository_url).toLowerCase());
        return s ? repoHiddenReason(s, now) === null : false;
      })
      .map((i) => ({
        url: issueUrl(repoFromApiUrl(i.repository_url), i.number),
        title: i.title,
        repo: repoFromApiUrl(i.repository_url),
      }));
  }

  async run(): Promise<{ sent: number; skipped: number; failed: number }> {
    const now = this.clock.now();
    const gh = this.github(this.opts.appToken);
    let sent = 0;
    let skipped = 0;
    let failed = 0;
    for (const user of await this.users.listDigestRecipients(now)) {
      try {
        const repos = await this.watchlist.list(user.id);
        const issues = await this.newIssues(gh, repos, now);
        if (issues.length === 0) {
          skipped++;
        } else {
          const unsubscribeUrl = `${this.opts.appUrl}/api/unsubscribe?u=${user.id}&t=${unsubscribeToken(user.id, this.opts.secret)}`;
          const mail = renderDigest(issues, unsubscribeUrl, this.opts.appUrl);
          await this.mailer.send({
            to: user.email as string,
            ...mail,
            headers: {
              "List-Unsubscribe": `<${unsubscribeUrl}>`,
              "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
            },
          });
          sent++;
        }
        await this.users.markDigestSent(user.id, now);
      } catch (err) {
        failed++;
        this.logger.error("digest failed", { user: user.id, err });
      }
    }
    return { sent, skipped, failed };
  }
}
