import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

/**
 * A fetch that stores GitHub responses on disk.
 * - "cache": serve from disk when present, otherwise fetch and save (backtest: re-runs cost no API calls).
 * - "replay": disk only; a missing response is an error (fixture tests).
 */
export type DiskMode = "cache" | "replay";

interface Stored {
  url: string;
  status: number;
  headers: Record<string, string>;
  body: string;
}

const KEPT_HEADERS = [
  "content-type",
  "etag",
  "link",
  "x-ratelimit-remaining",
  "x-ratelimit-reset",
  "retry-after",
];

export function diskKey(url: string, accept: string): string {
  const u = new URL(url);
  // Strip auth-bearing or volatile params; the key is the request identity.
  return createHash("sha1").update(`${accept}|${u.pathname}${u.search}`).digest("hex");
}

function headerOf(init: RequestInit | undefined, name: string): string {
  const h = init?.headers;
  if (!h) return "";
  if (h instanceof Headers) return h.get(name) ?? "";
  const rec = h as Record<string, string>;
  const key = Object.keys(rec).find((k) => k.toLowerCase() === name.toLowerCase());
  return key ? (rec[key] as string) : "";
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export interface DiskFetchOptions {
  /** Retries on 403/429 rate limits with back-off (scripts only; the app fails fast instead). */
  retries?: number;
  backoffMs?: number;
}

export function createDiskFetch(
  dir: string,
  mode: DiskMode,
  inner: typeof fetch = fetch,
  onNetwork?: (url: string) => void,
  opts: DiskFetchOptions = {},
): typeof fetch {
  return (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    const accept = headerOf(init, "accept");
    const file = path.join(dir, `${diskKey(url, accept)}.json`);
    try {
      const stored = JSON.parse(await readFile(file, "utf8")) as Stored;
      return new Response(stored.status === 204 || stored.status === 304 ? null : stored.body, {
        status: stored.status,
        headers: stored.headers,
      });
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== "ENOENT") throw err;
      if (mode === "replay") throw new Error(`No recorded response for ${url}`);
    }
    const { "If-None-Match": _drop, ...headers } = (init?.headers ?? {}) as Record<string, string>;
    onNetwork?.(url);
    // Long script runs see dropped sockets; retry those like rate limits instead of crashing.
    const send = async (): Promise<Response> => {
      for (let attempt = 0; ; attempt++) {
        try {
          return await inner(url, { ...init, headers });
        } catch (err) {
          if (attempt >= (opts.retries ?? 0)) throw err;
          await sleep((opts.backoffMs ?? 60_000) * (attempt + 1));
        }
      }
    };
    let res = await send();
    for (
      let attempt = 0;
      attempt < (opts.retries ?? 0) && (res.status === 403 || res.status === 429);
      attempt++
    ) {
      const retryAfter = Number(res.headers.get("retry-after") ?? 0) * 1000;
      const reset = Number(res.headers.get("x-ratelimit-reset") ?? 0) * 1000 - Date.now();
      const wait = Math.max(
        retryAfter,
        res.headers.get("x-ratelimit-remaining") === "0" ? reset : 0,
        (opts.backoffMs ?? 60_000) * (attempt + 1),
      );
      await sleep(Math.min(wait, 15 * 60_000));
      res = await send();
    }
    const body = await res.text();
    const kept: Record<string, string> = {};
    for (const h of KEPT_HEADERS) {
      const v = res.headers.get(h);
      if (v) kept[h] = v;
    }
    // Don't persist rate-limit failures: the next run should retry them.
    if (res.status !== 403 && res.status !== 429 && res.status < 500) {
      await mkdir(dir, { recursive: true });
      await writeFile(
        file,
        JSON.stringify({ url, status: res.status, headers: kept, body } satisfies Stored),
      );
    }
    return new Response(res.status === 204 || res.status === 304 ? null : body, {
      status: res.status,
      headers: kept,
    });
  }) as typeof fetch;
}
