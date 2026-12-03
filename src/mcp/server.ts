import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import type { Container } from "../container";
import type { GitHubClient } from "../lib/github/client";
import { AppError } from "../lib/errors";
import type { User } from "../repositories/users";

export interface McpContext {
  c: Container;
  gh: GitHubClient;
  user: User;
}

const text = (data: unknown) => ({
  content: [{ type: "text" as const, text: JSON.stringify(data, null, 2) }],
});
const failure = (err: unknown) => ({
  isError: true,
  content: [{ type: "text" as const, text: err instanceof AppError ? err.message : "Something went wrong" }],
});

/**
 * FirstPR as an MCP server (SPEC F8): `find_issues` and `brief_issue`. There is deliberately no tool
 * that writes code or posts to GitHub, and every returned issue was re-checked live just before.
 */
export function createMcpServer({ c, gh, user }: McpContext): McpServer {
  const server = new McpServer({ name: "firstpr", version: "1.0.0" });

  server.registerTool(
    "find_issues",
    {
      title: "Find beginner issues likely to get merged",
      description:
        "Open, unassigned beginner issues ranked by Merge Likelihood (0–100) with the score breakdown. Each result was re-checked live (assignee, state, linked PRs).",
      inputSchema: {
        languages: z
          .array(z.string())
          .max(5)
          .optional()
          .describe('Languages to search, e.g. ["TypeScript"]. Defaults to the user\'s profile.'),
        topic: z.string().optional(),
        difficulty: z.enum(["easy", "medium", "hard"]).optional(),
        minScore: z.number().int().min(0).max(100).optional(),
        limit: z.number().int().min(1).max(20).default(5),
      },
      annotations: { readOnlyHint: true, openWorldHint: true },
    },
    async (args) => {
      try {
        const langs = args.languages?.length ? args.languages : user.languages;
        const result = await c.services.finder.find({ ...user, languages: langs }, gh, {
          tab: "all",
          labels: "beginner",
          hideCrowded: false,
          phase: "full",
          topic: args.topic,
          difficulty: args.difficulty,
          minScore: args.minScore,
        });
        const out = [];
        for (const card of result.issues) {
          if (out.length >= args.limit) break;
          const status = await c.services.signals.check(gh, card.url);
          if (!status?.available) continue;
          out.push({
            url: card.url,
            title: card.title,
            repo: card.repo,
            score: card.score,
            breakdown: card.scoreParts.map((p) => `${p.label}: ${p.points}/${p.weight} (${p.detail})`),
            difficulty: card.difficulty,
            crowded: card.competition.crowded,
            aiPolicy: card.aiPolicy,
            getAssignedFirst: card.assignmentRequired,
            checkedAt: status.checkedAt,
          });
        }
        return text({ languages: langs, issues: out });
      } catch (err) {
        return failure(err);
      }
    },
  );

  server.registerTool(
    "brief_issue",
    {
      title: "Explain a GitHub issue before you work on it",
      description:
        "Plain-English summary, likely files (validated against the repo tree), setup steps, a plan, questions for the maintainer and a claim comment to copy. Never generates the fix.",
      inputSchema: { url: z.string().describe("https://github.com/{owner}/{repo}/issues/{n}") },
      annotations: { readOnlyHint: true, openWorldHint: true },
    },
    async ({ url }) => {
      try {
        const r = await c.services.briefing.brief(user, gh, url);
        return text({
          available: r.status?.available ?? null,
          cached: r.cached,
          briefing: r.briefing,
          note: "AI-generated, verify before acting. Write the code yourself.",
        });
      } catch (err) {
        return failure(err);
      }
    },
  );

  return server;
}
