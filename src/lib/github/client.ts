import { createHash } from "node:crypto";
import { AppError } from "../errors";
import type { Logger } from "../logger";

export const GITHUB_API = "https://api.github.com";

export class GitHubError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly path: string,
  ) {
    super(message);
    this.name = "GitHubError";
  }
}

interface CachedResponse {
  etag: string;
  body: unknown;
}

/** Bounded LRU of ETag responses. 304 replies don't count against GitHub's rate limit (SPEC §8). */
export class EtagCache {
  private map = new Map<string, CachedResponse>();
  constructor(private readonly max = 2000) {}
  get(key: string): CachedResponse | undefined {
    const hit = this.map.get(key);
    if (hit) {
      this.map.delete(key);
      this.map.set(key, hit);
    }
    return hit;
  }
  set(key: string, value: CachedResponse): void {
    this.map.delete(key);
    this.map.set(key, value);
    if (this.map.size > this.max) this.map.delete(this.map.keys().next().value as string);
  }
  get size(): number {
    return this.map.size;
  }
}

export interface GitHubClientOptions {
  token?: string;
  fetch?: typeof fetch;
  etagCache?: EtagCache;
  logger?: Logger;
  baseUrl?: string;
}

export interface RequestOptions {
  accept?: string;
  method?: "GET" | "HEAD";
}

export class GitHubClient {
  private readonly fetchImpl: typeof fetch;
  private readonly baseUrl: string;
  private readonly tokenKey: string;

  constructor(private readonly opts: GitHubClientOptions = {}) {
    this.fetchImpl = opts.fetch ?? globalThis.fetch.bind(globalThis);
    this.baseUrl = opts.baseUrl ?? GITHUB_API;
    // Responses can differ per token (private repos), so the ETag cache is keyed per token.
    this.tokenKey = opts.token ? createHash("sha256").update(opts.token).digest("hex").slice(0, 12) : "anon";
  }

  get authenticated(): boolean {
    return Boolean(this.opts.token);
  }

  private headers(accept: string, etag?: string): Record<string, string> {
    const h: Record<string, string> = {
      Accept: accept,
      "X-GitHub-Api-Version": "2022-11-28",
      "User-Agent": "firstpr-app",
    };
    if (this.opts.token) h.Authorization = `Bearer ${this.opts.token}`;
    if (etag) h["If-None-Match"] = etag;
    return h;
  }

  private async raw(path: string, options: RequestOptions = {}): Promise<{ status: number; body: unknown }> {
    const accept = options.accept ?? "application/vnd.github+json";
    const url = path.startsWith("http") ? path : `${this.baseUrl}${path}`;
    const cacheKey = `${this.tokenKey}|${accept}|${url}`;
    const cached = options.method === "HEAD" ? undefined : this.opts.etagCache?.get(cacheKey);
    const res = await this.fetchImpl(url, {
      method: options.method ?? "GET",
      headers: this.headers(accept, cached?.etag),
    });
    if (res.status === 304 && cached) return { status: 200, body: cached.body };
    if (res.status === 403 || res.status === 429) {
      const remaining = res.headers.get("x-ratelimit-remaining");
      const retryAfter = res.headers.get("retry-after");
      const body = await res
        .clone()
        .text()
        .catch(() => "");
      if (remaining === "0" || retryAfter || res.status === 429 || /secondary rate limit/i.test(body)) {
        const reset = Number(res.headers.get("x-ratelimit-reset") ?? 0);
        this.opts.logger?.warn("github rate limited", { path, reset });
        throw new AppError("rate_limited", "GitHub rate limit reached, try again shortly", {
          resetAt: reset ? new Date(reset * 1000).toISOString() : undefined,
        });
      }
    }
    if (res.status === 404 || res.status === 410 || res.status === 422 || res.status === 409) {
      return { status: res.status, body: null };
    }
    if (!res.ok) {
      const text = await res.text().catch(() => "");
      throw new GitHubError(res.status, `GitHub ${res.status} for ${path}: ${text.slice(0, 200)}`, path);
    }
    if (options.method === "HEAD") return { status: res.status, body: null };
    const isJson = accept.includes("json") && !accept.includes(".raw");
    const body = isJson ? await res.json() : await res.text();
    const etag = res.headers.get("etag");
    if (etag && this.opts.etagCache) this.opts.etagCache.set(cacheKey, { etag, body });
    return { status: res.status, body };
  }

  /** GET that throws on 404. */
  async get<T>(path: string, options?: RequestOptions): Promise<T> {
    const { status, body } = await this.raw(path, options);
    if (body === null) throw new GitHubError(status, `GitHub ${status} for ${path}`, path);
    return body as T;
  }

  /** GET that returns null on 404/410/422 (missing file, deleted issue, invalid search). */
  async getOrNull<T>(path: string, options?: RequestOptions): Promise<T | null> {
    const { body } = await this.raw(path, options);
    return (body as T) ?? null;
  }

  /** Raw file contents at a ref, or null when the file does not exist. */
  async getFileText(repo: string, filePath: string, ref?: string): Promise<string | null> {
    const q = ref ? `?ref=${encodeURIComponent(ref)}` : "";
    const encoded = filePath.split("/").map(encodeURIComponent).join("/");
    return this.getOrNull<string>(`/repos/${repo}/contents/${encoded}${q}`, {
      accept: "application/vnd.github.raw+json",
    });
  }
}

export type GitHubFactory = (token?: string) => GitHubClient;
