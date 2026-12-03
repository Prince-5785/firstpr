export interface FakeRoute {
  /** Exact pathname, "pathname?query" prefix, or a RegExp tested against pathname+search. */
  match: string | RegExp;
  status?: number;
  body?: unknown;
  headers?: Record<string, string>;
  /** Dynamic response; return undefined to fall through. */
  handler?: (
    url: URL,
    init?: RequestInit,
  ) => { status?: number; body?: unknown; headers?: Record<string, string> } | undefined;
}

export interface FakeGitHub {
  fetch: typeof fetch;
  calls: string[];
  routes: FakeRoute[];
}

function matches(route: FakeRoute, url: URL): boolean {
  const full = url.pathname + url.search;
  if (route.match instanceof RegExp) return route.match.test(decodeURIComponent(full));
  return route.match.includes("?")
    ? decodeURIComponent(full).startsWith(route.match)
    : url.pathname === route.match;
}

/** In-memory GitHub: routes are checked in order; unmatched requests return 404 like the real API. */
export function fakeGitHub(routes: FakeRoute[] = []): FakeGitHub {
  const calls: string[] = [];
  const fake: FakeGitHub = {
    calls,
    routes,
    fetch: (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(
        typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url,
      );
      calls.push(`${init?.method ?? "GET"} ${decodeURIComponent(url.pathname + url.search)}`);
      for (const r of fake.routes) {
        if (!matches(r, url)) continue;
        const dyn = r.handler?.(url, init);
        if (r.handler && !dyn) continue;
        const status = dyn?.status ?? r.status ?? 200;
        const body = dyn?.body ?? r.body;
        const headers = { "content-type": "application/json", ...(r.headers ?? {}), ...(dyn?.headers ?? {}) };
        return new Response(
          status === 204 || status === 304
            ? null
            : typeof body === "string"
              ? body
              : JSON.stringify(body ?? null),
          { status, headers },
        );
      }
      return new Response(JSON.stringify({ message: "Not Found" }), {
        status: 404,
        headers: { "content-type": "application/json" },
      });
    }) as typeof fetch,
  };
  return fake;
}
