import { z } from "zod";
import type { Clock } from "../lib/async";
import { signValue, verifySignature } from "../lib/crypto";
import { badRequest, notFound } from "../lib/errors";
import type { Logger } from "../lib/logger";
import type { Mailer } from "../lib/mailer";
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

/** Confirmation links expire after this long. */
export const EMAIL_LINK_TTL_MS = 3 * 86_400_000;

/** Signs user + exact address + expiry, so a link can't confirm a different address or be used late. */
const emailPayload = (userId: number, email: string, expires: number) =>
  `verify-email:${userId}:${email.toLowerCase()}:${expires}`;

export interface EmailVerificationDeps {
  mailer: Mailer;
  clock: Clock;
  logger: Logger;
  appUrl: string;
  secret: string;
}

export class ProfileService {
  constructor(
    private readonly users: UsersRepo,
    private readonly email: EmailVerificationDeps,
  ) {}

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

  /** Saves the profile. A new, unconfirmed email address gets a confirmation link. */
  async update(user: User, input: ProfileUpdateInput): Promise<{ user: User; confirmationSent: boolean }> {
    const updated = await this.users.updateProfile(user.id, {
      ...input,
      languages: input.languages ? normaliseLanguages(input.languages) : undefined,
      topics: input.topics ? normaliseTopics(input.topics) : undefined,
    });
    const changed = (updated.email ?? "").toLowerCase() !== (user.email ?? "").toLowerCase();
    const confirmationSent =
      changed && updated.email !== null && !updated.emailVerifiedAt
        ? await this.sendConfirmation(updated).then(
            () => true,
            (err: unknown) => {
              // The profile is saved either way; the user can press "Resend" later.
              this.email.logger.warn("email confirmation not sent", { user: user.id, err });
              return false;
            },
          )
        : false;
    return { user: updated, confirmationSent };
  }

  confirmationUrl(userId: number, email: string, expires: number): string {
    const t = signValue(emailPayload(userId, email, expires), this.email.secret);
    const q = new URLSearchParams({ u: String(userId), e: email, x: String(expires), t });
    return `${this.email.appUrl}/api/verify-email?${q}`;
  }

  /** Sends a confirmation link for the user's current, unconfirmed address. */
  async sendConfirmation(user: User): Promise<void> {
    if (!user.email) throw badRequest("Add an email address first");
    if (user.emailVerifiedAt) throw badRequest("This address is already confirmed");
    const url = this.confirmationUrl(
      user.id,
      user.email,
      this.email.clock.now().getTime() + EMAIL_LINK_TTL_MS,
    );
    const subject = "Confirm your email for the FirstPR digest";
    await this.email.mailer.send({
      to: user.email,
      subject,
      html: `<p>Confirm this address to get the weekly FirstPR digest:</p><p><a href="${escapeHtml(url)}">Confirm my email</a></p><p>The link works for 3 days. If you didn't ask for this, ignore this email: nothing will be sent.</p>`,
      text: `Confirm this address to get the weekly FirstPR digest:\n${url}\n\nThe link works for 3 days. If you didn't ask for this, ignore this email: nothing will be sent.`,
    });
  }

  /** Checks a confirmation link; true when the address was confirmed. */
  async confirmEmail(userId: number, email: string, expires: number, token: string): Promise<boolean> {
    if (!this.email.secret || !Number.isFinite(expires)) return false;
    if (!verifySignature(emailPayload(userId, email, expires), token, this.email.secret)) return false;
    const now = this.email.clock.now();
    if (now.getTime() > expires) return false;
    return this.users.markEmailVerified(userId, email, now);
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

function escapeHtml(s: string): string {
  return s.replace(
    /[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] as string,
  );
}
