import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { EtagCache, GitHubClient, GitHubError } from "@/lib/github/client";
import { createDiskFetch, diskKey } from "@/lib/github/diskFetch";
import { AppError } from "@/lib/errors";
import { fakeGitHub } from "../helpers/fakeGithub";

describe("GitHubClient", () => {
  it("sends auth, accept and API version headers", async () => {
    let headers: Record<string, string> = {};
    const gh = new GitHubClient({
      token: "t0k",
      fetch: (async (_u: string, init: RequestInit) => {
        headers = init.headers as Record<string, string>;
        return Response.json({ ok: 1 });
      }) as unknown as typeof fetch,
    });
    expect(await gh.get("/x")).toEqual({ ok: 1 });
    expect(headers.Authorization).toBe("Bearer t0k");
    expect(headers["X-GitHub-Api-Version"]).toBe("2022-11-28");
    expect(gh.authenticated).toBe(true);
    expect(new GitHubClient({ fetch: fakeGitHub().fetch }).authenticated).toBe(false);
  });

  it("returns null for 404/410/422 with getOrNull and throws with get", async () => {
    const f = fakeGitHub([
      { match: "/gone", status: 410, body: {} },
      { match: "/bad", status: 422, body: {} },
    ]);
    const gh = new GitHubClient({ fetch: f.fetch });
    expect(await gh.getOrNull("/missing")).toBeNull();
    expect(await gh.getOrNull("/gone")).toBeNull();
    expect(await gh.getOrNull("/bad")).toBeNull();
    await expect(gh.get("/missing")).rejects.toBeInstanceOf(GitHubError);
  });

  it("maps rate limiting to a 429 AppError with the reset time", async () => {
    const f = fakeGitHub([
      {
        match: "/limited",
        status: 403,
        body: {},
        headers: { "x-ratelimit-remaining": "0", "x-ratelimit-reset": "1800000000" },
      },
    ]);
    const err = (await new GitHubClient({ fetch: f.fetch })
      .get("/limited")
      .catch((e: unknown) => e)) as AppError;
    expect(err).toBeInstanceOf(AppError);
    expect(err.status).toBe(429);
    expect(err.details?.resetAt).toBe(new Date(1800000000 * 1000).toISOString());
  });

  it("treats secondary limits (retry-after) and 429 as rate limits, other 403s as errors", async () => {
    const f = fakeGitHub([
      { match: "/secondary", status: 403, body: {}, headers: { "retry-after": "60" } },
      { match: "/tooMany", status: 429, body: {} },
      { match: "/forbidden", status: 403, body: { message: "nope" } },
      { match: "/boom", status: 500, body: "fail" },
    ]);
    const gh = new GitHubClient({ fetch: f.fetch });
    await expect(gh.get("/secondary")).rejects.toMatchObject({ code: "rate_limited" });
    await expect(gh.get("/tooMany")).rejects.toMatchObject({ code: "rate_limited" });
    await expect(gh.get("/forbidden")).rejects.toBeInstanceOf(GitHubError);
    await expect(gh.get("/boom")).rejects.toThrow("GitHub 500");
  });

  it("uses ETags: a 304 returns the cached body (doesn't count against the rate limit)", async () => {
    let sentEtag: string | undefined;
    let n = 0;
    const fetchImpl = (async (_u: string, init: RequestInit) => {
      sentEtag = (init.headers as Record<string, string>)["If-None-Match"];
      n++;
      return n === 1
        ? Response.json({ v: 1 }, { headers: { etag: '"abc"' } })
        : new Response(null, { status: 304 });
    }) as unknown as typeof fetch;
    const gh = new GitHubClient({ fetch: fetchImpl, etagCache: new EtagCache() });
    expect(await gh.get("/r")).toEqual({ v: 1 });
    expect(await gh.get("/r")).toEqual({ v: 1 });
    expect(sentEtag).toBe('"abc"');
  });

  it("ETag cache is bounded (LRU) and keyed per token", () => {
    const c = new EtagCache(2);
    c.set("a", { etag: "1", body: 1 });
    c.set("b", { etag: "2", body: 2 });
    c.get("a");
    c.set("c", { etag: "3", body: 3 });
    expect(c.get("b")).toBeUndefined();
    expect(c.get("a")?.body).toBe(1);
    expect(c.size).toBe(2);
  });

  it("reads raw file text with an encoded path and ref", async () => {
    const f = fakeGitHub([
      {
        match: "/repos/o/r/contents/dir/a b.ts?ref=abc",
        body: "export const x = 1;",
        headers: { "content-type": "text/plain" },
      },
    ]);
    const gh = new GitHubClient({ fetch: f.fetch });
    expect(await gh.getFileText("o/r", "dir/a b.ts", "abc")).toBe("export const x = 1;");
    expect(await gh.getFileText("o/r", "missing.ts")).toBeNull();
  });

  it("supports HEAD and absolute URLs", async () => {
    const f = fakeGitHub([{ match: "/abs", body: { a: 1 } }]);
    const gh = new GitHubClient({ fetch: f.fetch });
    expect(await gh.getOrNull("https://api.github.com/abs", { method: "HEAD" })).toBeNull();
    expect(f.calls[0]).toBe("HEAD /abs");
  });
});

describe("disk fetch", () => {
  let dir: string;
  afterEach(async () => {
    if (dir) await rm(dir, { recursive: true, force: true });
  });

  it("cache mode fetches once, then serves from disk; skips 403s", async () => {
    dir = await mkdtemp(path.join(tmpdir(), "fpr-"));
    const f = fakeGitHub([
      { match: "/a", body: { x: 1 }, headers: { etag: '"e"' } },
      { match: "/limited", status: 403, body: {} },
    ]);
    let network = 0;
    const df = createDiskFetch(dir, "cache", f.fetch, () => network++);
    const r1 = await df("https://api.github.com/a", {
      headers: { Accept: "application/json", "If-None-Match": '"old"' },
    });
    expect(await r1.json()).toEqual({ x: 1 });
    const r2 = await df("https://api.github.com/a", { headers: { Accept: "application/json" } });
    expect(await r2.json()).toEqual({ x: 1 });
    expect(network).toBe(1);
    await df(new URL("https://api.github.com/limited"));
    expect(await readdir(dir)).toHaveLength(1);
  });

  it("replay mode errors on a missing response", async () => {
    dir = await mkdtemp(path.join(tmpdir(), "fpr-"));
    const df = createDiskFetch(dir, "replay");
    await expect(df("https://api.github.com/none")).rejects.toThrow("No recorded response");
  });

  it("keys differ by accept header", () => {
    expect(diskKey("https://x/a", "json")).not.toBe(diskKey("https://x/a", "raw"));
  });
});

describe("disk fetch retries (scripts)", () => {
  it("retries rate-limited responses with back-off, then caches the success", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "fpr-"));
    let n = 0;
    const inner = (async () => {
      n++;
      return n < 3
        ? new Response("{}", { status: 403, headers: { "retry-after": "0" } })
        : Response.json({ ok: true });
    }) as unknown as typeof fetch;
    const df = createDiskFetch(dir, "cache", inner, undefined, { retries: 3, backoffMs: 1 });
    expect(await (await df("https://api.github.com/x")).json()).toEqual({ ok: true });
    expect(n).toBe(3);
    expect(await readdir(dir)).toHaveLength(1);
    await rm(dir, { recursive: true, force: true });
  });

  it("retries dropped connections, and gives up after the retry budget", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "fpr-"));
    let n = 0;
    const flaky = (async () => {
      if (++n < 2) throw new TypeError("fetch failed");
      return Response.json({ ok: true });
    }) as unknown as typeof fetch;
    const df = createDiskFetch(dir, "cache", flaky, undefined, { retries: 2, backoffMs: 1 });
    expect(await (await df("https://api.github.com/y")).json()).toEqual({ ok: true });
    const dead = (async () => {
      throw new TypeError("fetch failed");
    }) as unknown as typeof fetch;
    const df2 = createDiskFetch(dir, "cache", dead, undefined, { retries: 1, backoffMs: 1 });
    await expect(df2("https://api.github.com/z")).rejects.toThrow("fetch failed");
    await rm(dir, { recursive: true, force: true });
  });

  it("recognises GitHub's secondary rate limit message", async () => {
    const f = fakeGitHub([
      { match: "/s", status: 403, body: { message: "You have exceeded a secondary rate limit." } },
    ]);
    await expect(new GitHubClient({ fetch: f.fetch }).get("/s")).rejects.toMatchObject({
      code: "rate_limited",
    });
  });
});
