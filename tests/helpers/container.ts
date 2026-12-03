import { createContainer, setContainer, type Container } from "@/container";
import { getConfig } from "@/lib/config";
import { encryptSecret } from "@/lib/crypto";
import type { Db } from "@/lib/db/types";
import { EtagCache, GitHubClient } from "@/lib/github/client";
import type { BriefingLlm } from "@/lib/llm/types";
import { createLogger } from "@/lib/logger";
import type { EmailMessage, Mailer } from "@/lib/mailer";
import type { LlmBriefing } from "@/domain/briefing";
import { fakeGitHub, type FakeGitHub, type FakeRoute } from "./fakeGithub";
import { NOW } from "./factories";

export const TEST_KEY = Buffer.alloc(32, 7).toString("base64");

export interface TestEnv {
  c: Container;
  gh: FakeGitHub;
  auth: { userId: number | null };
  clock: { current: Date };
  llmCalls: unknown[];
  llmOutput: { value: LlmBriefing | Error };
  sent: EmailMessage[];
  tokens: (string | undefined)[];
  deepwiki: { status: number };
}

export const defaultBriefing: LlmBriefing = {
  summary: "The date formatter prints the wrong month.",
  likely_files: [
    { path: "src/utils/format.ts", why: "Formats dates" },
    { path: "src/invented/ghost.ts", why: "Made up" },
  ],
  setup_steps: ["npm install", "npm test"],
  plan: ["Read format.ts", "Reproduce with a test", "```js\nconst fix = 1;\n```Run npm test"],
  questions_to_ask_maintainer: ["Should the fix also cover the UTC variant?"],
  claim_comment_draft: "Hi! I'd like to work on this. Should the fix also cover the UTC variant?",
};

export function buildTestContainer(
  db: Db,
  routes: FakeRoute[] = [],
  configOverrides: Record<string, string> = {},
): TestEnv {
  const gh = fakeGitHub(routes);
  const env: Omit<TestEnv, "c"> = {
    gh,
    auth: { userId: null },
    clock: { current: NOW },
    llmCalls: [],
    llmOutput: { value: defaultBriefing },
    sent: [],
    tokens: [],
    deepwiki: { status: 200 },
  };
  const llm: BriefingLlm = {
    model: "test-model",
    async generate(input) {
      env.llmCalls.push(input);
      if (env.llmOutput.value instanceof Error) throw env.llmOutput.value;
      return structuredClone(env.llmOutput.value);
    },
  };
  const mailer: Mailer = {
    async send(msg) {
      env.sent.push(msg);
    },
  };
  const config = getConfig({
    NODE_ENV: "test",
    TOKEN_ENCRYPTION_KEY: TEST_KEY,
    AUTH_SECRET: "test-auth-secret-0123456789",
    CRON_SECRET: "cron-secret",
    ADMIN_GITHUB_IDS: String(Math.abs(hashCode("admin"))),
    APP_URL: "https://firstpr.test",
    GITHUB_APP_TOKEN: "app-token",
    ...configOverrides,
  } as NodeJS.ProcessEnv);
  const etagCache = new EtagCache();
  const c = createContainer({
    db,
    config,
    logger: createLogger("silent"),
    github: (token) => {
      env.tokens.push(token);
      return new GitHubClient({ token, fetch: gh.fetch, etagCache });
    },
    llm,
    mailer,
    httpFetch: (async () => new Response(null, { status: env.deepwiki.status })) as typeof fetch,
    clock: { now: () => env.clock.current },
    sessionUserId: async () => env.auth.userId,
  });
  setContainer(c);
  return { ...env, c };
}

/** Creates a signed-in user with an encrypted token and returns its id. */
export async function signIn(
  env: TestEnv,
  login = "alice",
  over: { languages?: string[]; topics?: string[] } = {},
): Promise<number> {
  const { user } = await env.c.repos.users.upsertFromGithub({
    githubId: String(Math.abs(hashCode(login))),
    login,
    avatarUrl: null,
    email: `${login}@example.com`,
    accessTokenEnc: encryptSecret(`token-${login}`, TEST_KEY),
  });
  await env.c.repos.users.updateProfile(user.id, {
    languages: over.languages ?? ["TypeScript"],
    topics: over.topics ?? [],
    onboarded: true,
  });
  env.auth.userId = user.id;
  return user.id;
}

function hashCode(s: string): number {
  let h = 0;
  for (const ch of s) h = (h * 31 + ch.charCodeAt(0)) | 0;
  return h;
}

export function req(
  url: string,
  init: { method?: string; body?: unknown; headers?: Record<string, string> } = {},
): Request {
  const headers: Record<string, string> = { ...(init.headers ?? {}) };
  if (init.body !== undefined && !headers["content-type"]) headers["content-type"] = "application/json";
  return new Request(`https://firstpr.test${url}`, {
    method: init.method ?? "GET",
    headers,
    body:
      init.body === undefined
        ? undefined
        : typeof init.body === "string"
          ? init.body
          : JSON.stringify(init.body),
  });
}

export const params = <P>(p: P) => ({ params: Promise.resolve(p) });
