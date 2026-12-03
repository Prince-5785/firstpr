import type { Container } from "./container";
import { requireValue } from "./lib/config";
import { encryptSecret } from "./lib/crypto";

interface GithubProfile {
  id?: number | string;
  login?: string;
  avatar_url?: string;
  email?: string | null;
}

interface Account {
  provider?: string;
  access_token?: string;
}

/**
 * Auth.js callbacks. At sign-in the GitHub token is encrypted into the users table; the session JWT
 * only carries the user id and login, so the token never reaches the browser (SPEC §6, §9).
 */
export function createAuthCallbacks(getContainer: () => Promise<Container>) {
  return {
    async signIn({
      account,
      profile,
    }: {
      account?: Account | null;
      profile?: GithubProfile | null;
    }): Promise<boolean> {
      if (account?.provider !== "github" || !account.access_token || !profile?.id || !profile.login)
        return false;
      const c = await getContainer();
      const { user, created } = await c.repos.users.upsertFromGithub({
        githubId: String(profile.id),
        login: profile.login,
        avatarUrl: profile.avatar_url ?? null,
        email: profile.email ?? null,
        accessTokenEnc: encryptSecret(account.access_token, requireValue(c.config, "TOKEN_ENCRYPTION_KEY")),
      });
      if (created) await c.repos.events.record(user.id, "sign_up", null, c.clock.now());
      return true;
    },

    async jwt<T extends Record<string, unknown>>({
      token,
      account,
      profile,
    }: {
      token: T;
      account?: Account | null;
      profile?: GithubProfile | null;
    }): Promise<T> {
      if (account && profile?.id) {
        const c = await getContainer();
        const user = await c.repos.users.getByGithubId(String(profile.id));
        if (user) return { ...token, uid: String(user.id), login: user.login };
      }
      return token;
    },

    async session<S extends { user: { id?: string; login?: string } }>({
      session,
      token,
    }: {
      session: S;
      token: { uid?: unknown; login?: unknown };
    }): Promise<S> {
      if (token.uid) {
        session.user.id = String(token.uid);
        session.user.login = String(token.login ?? "");
      }
      return session;
    },
  };
}
