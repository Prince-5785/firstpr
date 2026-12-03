import type { Db } from "../lib/db/types";

export interface RepoStats {
  repo: string;
  stars: number;
  archived: boolean;
  defaultBranch: string;
  sizeKb: number;
  topics: string[];
  language: string | null;
  newcomerMergeRate: number | null;
  newcomerPrSample: number;
  medianFirstResponseHours: number | null;
  responseSample: number;
  pushedAt: Date | null;
  hasContributing: boolean;
  hasLicense: boolean;
  licenseSpdx: string | null;
  hasCoc: boolean;
  prRestricted: boolean;
  prRestrictionReason: string | null;
  aiPolicy: string | null;
  assignmentRequired: boolean;
  hasDeepwiki: boolean;
  computedAt: Date;
}

interface Row {
  repo: string;
  stars: number;
  archived: boolean;
  default_branch: string;
  size_kb: number;
  topics: string[];
  language: string | null;
  newcomer_merge_rate: number | null;
  newcomer_pr_sample: number;
  median_first_response_hours: number | null;
  response_sample: number;
  pushed_at: Date | null;
  has_contributing: boolean;
  has_license: boolean;
  license_spdx: string | null;
  has_coc: boolean;
  pr_restricted: boolean;
  pr_restriction_reason: string | null;
  ai_policy: string | null;
  assignment_required: boolean;
  has_deepwiki: boolean;
  computed_at: Date;
}

const toStats = (r: Row): RepoStats => ({
  repo: r.repo,
  stars: r.stars,
  archived: r.archived,
  defaultBranch: r.default_branch,
  sizeKb: r.size_kb,
  topics: r.topics,
  language: r.language,
  newcomerMergeRate: r.newcomer_merge_rate,
  newcomerPrSample: r.newcomer_pr_sample,
  medianFirstResponseHours: r.median_first_response_hours,
  responseSample: r.response_sample,
  pushedAt: r.pushed_at,
  hasContributing: r.has_contributing,
  hasLicense: r.has_license,
  licenseSpdx: r.license_spdx,
  hasCoc: r.has_coc,
  prRestricted: r.pr_restricted,
  prRestrictionReason: r.pr_restriction_reason,
  aiPolicy: r.ai_policy,
  assignmentRequired: r.assignment_required,
  hasDeepwiki: r.has_deepwiki,
  computedAt: r.computed_at,
});

export class RepoStatsRepo {
  constructor(private readonly db: Db) {}

  async get(repo: string): Promise<RepoStats | null> {
    return (await this.getMany([repo])).get(repo.toLowerCase()) ?? null;
  }

  /** Keyed by lower-cased repo name. */
  async getMany(repos: string[]): Promise<Map<string, RepoStats>> {
    if (repos.length === 0) return new Map();
    const rows = await this.db.query<Row>("select * from repo_stats where lower(repo) = any($1::text[])", [
      repos.map((r) => r.toLowerCase()),
    ]);
    return new Map(rows.map((r) => [r.repo.toLowerCase(), toStats(r)]));
  }

  async upsert(s: RepoStats): Promise<void> {
    await this.db.query(
      `insert into repo_stats (repo, stars, archived, default_branch, size_kb, topics, language,
         newcomer_merge_rate, newcomer_pr_sample, median_first_response_hours, response_sample, pushed_at,
         has_contributing, has_license, license_spdx, has_coc, pr_restricted, pr_restriction_reason,
         ai_policy, assignment_required, has_deepwiki, computed_at)
       values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22)
       on conflict (repo) do update set
         stars = excluded.stars, archived = excluded.archived, default_branch = excluded.default_branch,
         size_kb = excluded.size_kb, topics = excluded.topics, language = excluded.language,
         newcomer_merge_rate = excluded.newcomer_merge_rate, newcomer_pr_sample = excluded.newcomer_pr_sample,
         median_first_response_hours = excluded.median_first_response_hours,
         response_sample = excluded.response_sample, pushed_at = excluded.pushed_at,
         has_contributing = excluded.has_contributing, has_license = excluded.has_license,
         license_spdx = excluded.license_spdx, has_coc = excluded.has_coc,
         pr_restricted = excluded.pr_restricted, pr_restriction_reason = excluded.pr_restriction_reason,
         ai_policy = excluded.ai_policy, assignment_required = excluded.assignment_required,
         has_deepwiki = excluded.has_deepwiki, computed_at = excluded.computed_at`,
      [
        s.repo,
        s.stars,
        s.archived,
        s.defaultBranch,
        s.sizeKb,
        s.topics,
        s.language,
        s.newcomerMergeRate,
        s.newcomerPrSample,
        s.medianFirstResponseHours,
        s.responseSample,
        s.pushedAt?.toISOString() ?? null,
        s.hasContributing,
        s.hasLicense,
        s.licenseSpdx,
        s.hasCoc,
        s.prRestricted,
        s.prRestrictionReason,
        s.aiPolicy,
        s.assignmentRequired,
        s.hasDeepwiki,
        s.computedAt.toISOString(),
      ],
    );
  }

  /** Repos whose issues were shown most in the window, for the cron refresh (SPEC §6). */
  async mostViewed(limit: number, since: Date): Promise<string[]> {
    const rows = await this.db.query<{ repo: string }>(
      `select regexp_replace(issue_url, '^https://github\\.com/([^/]+/[^/]+)/issues/\\d+$', '\\1') as repo, count(*) as n
       from issue_impressions where at >= $2
       group by 1 order by n desc, repo limit $1`,
      [limit, since.toISOString()],
    );
    return rows.map((r) => r.repo);
  }
}
