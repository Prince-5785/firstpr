import NextAuth from "next-auth";
import GitHub from "next-auth/providers/github";
import { createAuthCallbacks } from "./authCallbacks";
import { getContainer } from "./container";

const callbacks = createAuthCallbacks(getContainer);

/** GitHub OAuth with read-only scope (SPEC F1). Token handling lives in authCallbacks.ts. */
export const { handlers, auth, signIn, signOut } = NextAuth({
  providers: [GitHub({ authorization: { params: { scope: "read:user" } } })],
  session: { strategy: "jwt", maxAge: 30 * 24 * 3600 },
  pages: { signIn: "/" },
  callbacks: {
    signIn: ({ account, profile }) =>
      callbacks.signIn({ account, profile: profile as Parameters<typeof callbacks.signIn>[0]["profile"] }),
    jwt: ({ token, account, profile }) =>
      callbacks.jwt({ token, account, profile: profile as Parameters<typeof callbacks.jwt>[0]["profile"] }),
    session: ({ session, token }) =>
      callbacks.session({ session, token: token as { uid?: unknown; login?: unknown } }),
  },
});
