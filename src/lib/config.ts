import { z } from "zod";

const schema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  DATABASE_URL: z.string().min(1).optional(),
  /** PEM CA certificate of the database server (Supabase: Database settings → SSL certificate). */
  DATABASE_CA_CERT: z.string().startsWith("-----BEGIN CERTIFICATE-----").optional(),
  AUTH_SECRET: z.string().min(16).optional(),
  AUTH_GITHUB_ID: z.string().optional(),
  AUTH_GITHUB_SECRET: z.string().optional(),
  TOKEN_ENCRYPTION_KEY: z.string().optional(),
  GITHUB_APP_TOKEN: z.string().optional(),
  ANTHROPIC_API_KEY: z.string().optional(),
  GEMINI_API_KEY: z.string().optional(),
  /** Which briefing model to use when both keys are set; default: whichever key is present (Claude first). */
  LLM_PROVIDER: z.preprocess((v) => (v === "" ? undefined : v), z.enum(["claude", "gemini"]).optional()),
  /** Defaults per provider: claude-opus-5-5 or gemini-3.5-flash-lite. */
  LLM_MODEL: z.string().optional(),
  CRON_SECRET: z.string().optional(),
  /** GitHub numeric user ids (never change, unlike logins) allowed on /admin/stats. */
  ADMIN_GITHUB_IDS: z.string().default(""),
  RESEND_API_KEY: z.string().optional(),
  DIGEST_FROM_EMAIL: z.string().default("FirstPR <digest@firstpr.dev>"),
  APP_URL: z.string().url().default("http://localhost:3000"),
  BRIEFING_DAILY_LIMIT: z.coerce.number().int().positive().default(10),
  LOG_LEVEL: z.enum(["debug", "info", "warn", "error", "silent"]).default("info"),
});

export type AppConfig = z.infer<typeof schema>;

let cached: AppConfig | undefined;

/** Parses process.env once. Optional values are checked where they are used, so the build works without secrets. */
export function getConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  if (env !== process.env) return parse(env);
  cached ??= parse(env);
  return cached;
}

/** `KEY=` with nothing after it (as in a fresh copy of .env.example) means "not set", not "empty string". */
function parse(env: NodeJS.ProcessEnv): AppConfig {
  return schema.parse(Object.fromEntries(Object.entries(env).filter(([, v]) => v !== "")));
}

export function resetConfigForTests(): void {
  cached = undefined;
}

export function requireValue<K extends keyof AppConfig>(
  config: AppConfig,
  key: K,
): NonNullable<AppConfig[K]> {
  const value = config[key];
  if (value === undefined || value === null || value === "") {
    throw new Error(`Missing required environment variable ${String(key)}`);
  }
  return value as NonNullable<AppConfig[K]>;
}

/** Admin GitHub ids from ADMIN_GITHUB_IDS. Ids, not logins: a renamed login can be registered by someone else. */
export function adminGithubIds(config: AppConfig): Set<string> {
  return new Set(
    config.ADMIN_GITHUB_IDS.split(",")
      .map((s) => s.trim())
      .filter((s) => /^\d+$/.test(s)),
  );
}
