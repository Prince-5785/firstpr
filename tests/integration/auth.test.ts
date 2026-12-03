import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createAuthCallbacks } from "@/authCallbacks";
import { decryptSecret } from "@/lib/crypto";
import type { Db } from "@/lib/db/types";
import { buildTestContainer, TEST_KEY, type TestEnv } from "../helpers/container";
import { createTestDb, resetDb } from "../helpers/db";

let db: Db;
let env: TestEnv;
let cb: ReturnType<typeof createAuthCallbacks>;
beforeAll(async () => {
  db = await createTestDb();
});
afterAll(() => db.close());
beforeEach(async () => {
  await resetDb(db);
  env = buildTestContainer(db);
  cb = createAuthCallbacks(async () => env.c);
});

const account = { provider: "github", access_token: "gho_secret" };
const profile = {
  id: 42,
  login: "octo",
  avatar_url: "https://avatars.githubusercontent.com/u/42",
  email: "o@c.to",
};

describe("Auth.js callbacks (SPEC F1, §9)", () => {
  it("first sign-in creates the user with an encrypted token and a sign_up event", async () => {
    expect(await cb.signIn({ account, profile })).toBe(true);
    const user = (await env.c.repos.users.getByGithubId("42"))!;
    expect(user.login).toBe("octo");
    expect(user.accessTokenEnc).not.toContain("gho_secret");
    expect(decryptSecret(user.accessTokenEnc!, TEST_KEY)).toBe("gho_secret");
    await cb.signIn({ account: { ...account, access_token: "gho_new" }, profile });
    expect((await env.c.services.admin.funnel()).signUps).toBe(1);
    expect(decryptSecret((await env.c.repos.users.getByGithubId("42"))!.accessTokenEnc!, TEST_KEY)).toBe(
      "gho_new",
    );
  });

  it("rejects other providers, missing tokens and incomplete profiles", async () => {
    expect(await cb.signIn({ account: { provider: "google", access_token: "x" }, profile })).toBe(false);
    expect(await cb.signIn({ account: { provider: "github" }, profile })).toBe(false);
    expect(await cb.signIn({ account, profile: { login: "x" } })).toBe(false);
    expect(await cb.signIn({ account: null, profile: null })).toBe(false);
  });

  it("the JWT carries only the user id and login, never the GitHub token", async () => {
    await cb.signIn({ account, profile });
    const token = await cb.jwt({ token: { sub: "x" } as Record<string, unknown>, account, profile });
    expect(token).toMatchObject({ uid: expect.any(String), login: "octo" });
    expect(JSON.stringify(token)).not.toContain("gho_secret");
    expect(await cb.jwt({ token: { a: 1 } as Record<string, unknown> })).toEqual({ a: 1 });
    expect(
      await cb.jwt({ token: { a: 1 } as Record<string, unknown>, account, profile: { id: 999 } }),
    ).toEqual({ a: 1 });
  });

  it("the session exposes the id and login", async () => {
    const s = await cb.session({
      session: { user: {} as { id?: string; login?: string } },
      token: { uid: "7", login: "octo" },
    });
    expect(s.user).toEqual({ id: "7", login: "octo" });
    expect((await cb.session({ session: { user: {} as { id?: string } }, token: {} })).user).toEqual({});
  });
});
