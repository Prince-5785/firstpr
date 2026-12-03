/**
 * Local MCP server (SPEC F8) over stdio. Uses PGlite in ~/.firstpr/db for its cache, so no Postgres is needed.
 *   GITHUB_TOKEN=... ANTHROPIC_API_KEY=... npm run mcp
 * Claude Code: claude mcp add firstpr -- npx tsx /path/to/firstpr/scripts/mcp-server.ts
 */
import { mkdir } from "node:fs/promises";
import { homedir } from "node:os";
import path from "node:path";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { createContainer } from "../src/container";
import { systemClock } from "../src/lib/async";
import { getConfig } from "../src/lib/config";
import { createPgliteDb } from "../src/lib/db/pglite";
import { migrate } from "../src/lib/db/migrate";
import { EtagCache, GitHubClient } from "../src/lib/github/client";
import type { GhUser } from "../src/lib/github/types";
import { createClaudeLlm } from "../src/lib/llm/claude";
import { createBriefingLlm, DEFAULT_CLAUDE_MODEL } from "../src/lib/llm";
import { createLogger } from "../src/lib/logger";
import { disabledMailer } from "../src/lib/mailer";
import { createMcpServer } from "../src/mcp/server";

const token = process.env.GITHUB_TOKEN;
if (!token) {
  console.error("Set GITHUB_TOKEN (e.g. GITHUB_TOKEN=$(gh auth token)).");
  process.exit(1);
}
const dir = process.env.FIRSTPR_HOME ?? path.join(homedir(), ".firstpr");
await mkdir(dir, { recursive: true });
const db = await createPgliteDb(path.join(dir, "db"));
await migrate(db, path.resolve(import.meta.dirname, "../migrations"));

const config = getConfig();
// Logs go to stderr: stdout carries the MCP protocol.
const logger = createLogger(config.LOG_LEVEL, { app: "firstpr-mcp" }, (line) =>
  process.stderr.write(line + "\n"),
);
const etagCache = new EtagCache();
const gh = new GitHubClient({ token, etagCache, logger });
const c = createContainer({
  db,
  config,
  logger,
  github: (t) => new GitHubClient({ token: t ?? token, etagCache, logger }),
  llm: createBriefingLlm(config) ?? createClaudeLlm(undefined, config.LLM_MODEL ?? DEFAULT_CLAUDE_MODEL),
  mailer: disabledMailer,
  httpFetch: fetch,
  clock: systemClock,
  sessionUserId: async () => null,
});

const me = await gh.get<GhUser>("/user");
const { user } = await c.repos.users.upsertFromGithub({
  githubId: String(me.id),
  login: me.login,
  avatarUrl: me.avatar_url ?? null,
  email: null,
  accessTokenEnc: "local-mcp",
});
const profile = user.languages.length
  ? user
  : (await c.services.profile.update(user, await c.services.profile.detectSkills(gh, me.login))).user;

await createMcpServer({ c, gh, user: profile }).connect(new StdioServerTransport());
logger.info("FirstPR MCP server ready", { login: me.login });
