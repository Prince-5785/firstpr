import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { Db } from "@/lib/db/types";
import { createMcpServer } from "@/mcp/server";
import { buildTestContainer, signIn, type TestEnv } from "../helpers/container";
import { createTestDb, resetDb } from "../helpers/db";
import { ghIssue } from "../helpers/factories";
import { finderScenario, issueRoute } from "../helpers/scenario";

let db: Db;
let env: TestEnv;
let client: Client;

beforeAll(async () => {
  db = await createTestDb();
});
afterAll(() => db.close());
beforeEach(async () => {
  await resetDb(db);
  env = buildTestContainer(db, [
    ...finderScenario().routes,
    {
      match: "/repos/good/repo/git/trees/main",
      body: { sha: "t", truncated: false, tree: [{ path: "src/utils/format.ts", type: "blob" }] },
    },
  ]);
  const id = await signIn(env);
  const user = (await env.c.repos.users.getById(id))!;
  const server = createMcpServer({ c: env.c, gh: env.c.github("tok"), user });
  const [a, b] = InMemoryTransport.createLinkedPair();
  client = new Client({ name: "test", version: "1" });
  await Promise.all([server.connect(a), client.connect(b)]);
});

type TextResult = { content: { type: string; text: string }[]; isError?: boolean };
const call = async (name: string, args: Record<string, unknown>) =>
  (await client.callTool({ name, arguments: args })) as TextResult;
const parse = (r: TextResult) => JSON.parse(r.content[0]!.text);

describe("MCP server (SPEC F8)", () => {
  it("exposes exactly find_issues and brief_issue, both read-only (no code generation tool)", async () => {
    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name).sort()).toEqual(["brief_issue", "find_issues"]);
    expect(tools.every((t) => t.annotations?.readOnlyHint)).toBe(true);
  });

  it("find_issues returns live-checked issues with a score breakdown", async () => {
    const out = parse(await call("find_issues", { languages: ["TypeScript"], limit: 5 }));
    expect(out.issues.map((i: { url: string }) => i.url)).toEqual(
      expect.arrayContaining(["https://github.com/good/repo/issues/1"]),
    );
    expect(out.issues[0].breakdown).toHaveLength(6);
    expect(out.issues[0].checkedAt).toBeDefined();
  });

  it("find_issues drops issues taken since the search was cached", async () => {
    parse(await call("find_issues", { limit: 5 }));
    env.gh.routes.unshift(
      issueRoute(
        ghIssue("good/repo", 1, { assignee: { login: "x", id: 1 }, assignees: [{ login: "x", id: 1 }] }),
      ),
    );
    const out = parse(await call("find_issues", { limit: 5 }));
    expect(out.issues.map((i: { url: string }) => i.url)).not.toContain(
      "https://github.com/good/repo/issues/1",
    );
  });

  it("find_issues respects the limit", async () => {
    expect(parse(await call("find_issues", { limit: 1 })).issues).toHaveLength(1);
  });

  it("brief_issue returns a validated briefing with a verify note", async () => {
    const out = parse(await call("brief_issue", { url: "https://github.com/good/repo/issues/1" }));
    expect(out.briefing.likely_files.map((f: { path: string }) => f.path)).toEqual(["src/utils/format.ts"]);
    expect(out.note).toContain("Write the code yourself");
  });

  it("returns tool errors instead of throwing", async () => {
    const bad = await call("brief_issue", { url: "https://evil.com/x" });
    expect(bad.isError).toBe(true);
    expect(bad.content[0]!.text).toContain("GitHub issue URL");
    env.gh.routes.unshift({ match: /^\/search\/issues/, status: 500, body: "down" });
    await db.query("delete from search_cache");
    const err = await call("find_issues", {});
    expect(err.isError).toBe(true);
    expect(err.content[0]!.text).toBe("Something went wrong");
  });
});
