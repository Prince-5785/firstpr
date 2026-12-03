import { z } from "zod";
import { notFound } from "../lib/errors";
import type { GitHubClient } from "../lib/github/client";
import type { GhIssue, GhRepo, GhSearchResult } from "../lib/github/types";
import { detectLanguages, detectTopics, normaliseLanguages, normaliseTopics } from "../domain/skills";
import { repoFromApiUrl } from "../domain/urls";
import type { User, UsersRepo } from "../repositories/users";

export const profileUpdateSchema = z
  .object({
    languages: z.array(z.string().max(30)).max(20).optional(),
    topics: z.array(z.string().max(50)).max(40).optional(),
    difficulty: z.enum(["any", "easy", "medium", "hard"]).optional(),
    publicProfile: z.boolean().optional(),
    digestOptIn: z.boolean().optional(),
    email: z.string().trim().email().max(254).nullable().optional(),
    onboarded: z.boolean().optional(),
  })
  .strict();
export type ProfileUpdateInput = z.infer<typeof profileUpdateSchema>;

export interface PublicProfile {
  login: string;
  avatarUrl: string | null;
  mergedCount: number;
  repos: string[];
  prs: { url: string; title: string; repo: string; mergedAt: string | null }[];
}

export class ProfileService {
  constructor(private readonly users: UsersRepo) {}

  /** Languages from public repos (top 5) and topics from starred repos (top 10) (SPEC F1). */
  async detectSkills(gh: GitHubClient, login: string): Promise<{ languages: string[]; topics: string[] }> {
    const [repos, starred] = await Promise.all([
      gh.getOrNull<(GhRepo & { fork?: boolean })[]>(
        `/users/${encodeURIComponent(login)}/repos?per_page=100&sort=pushed`,
      ),
      gh.getOrNull<GhRepo[]>(`/users/${encodeURIComponent(login)}/starred?per_page=100`),
    ]);
    return { languages: detectLanguages(repos ?? []), topics: detectTopics(starred ?? []) };
  }

  async update(user: User, input: ProfileUpdateInput): Promise<User> {
    return this.users.updateProfile(user.id, {
      ...input,
      languages: input.languages ? normaliseLanguages(input.languages) : undefined,
      topics: input.topics ? normaliseTopics(input.topics) : undefined,
    });
  }

  /** Public page /u/{login}: only for users who opted in (off by default). */
  async publicProfile(gh: GitHubClient, login: string): Promise<PublicProfile> {
    const user = await this.users.getByLogin(login);
    if (!user || !user.publicProfile) throw notFound("No public profile");
    const q = encodeURIComponent(`is:pr is:merged author:${user.login}`);
    const res = await gh.getOrNull<GhSearchResult<GhIssue>>(
      `/search/issues?q=${q}&sort=updated&order=desc&per_page=100`,
    );
    const prs = (res?.items ?? [])
      .filter(
        (i) => !repoFromApiUrl(i.repository_url).toLowerCase().startsWith(`${user.login.toLowerCase()}/`),
      )
      .map((i) => ({
        url: i.html_url,
        title: i.title,
        repo: repoFromApiUrl(i.repository_url),
        mergedAt: i.pull_request?.merged_at ?? null,
      }));
    return {
      login: user.login,
      avatarUrl: user.avatarUrl,
      mergedCount: prs.length,
      repos: [...new Set(prs.map((p) => p.repo))],
      prs,
    };
  }
}
