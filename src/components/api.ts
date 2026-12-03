/** Browser-side JSON fetch. Errors carry the API's message, or "Request failed (status)". */
export async function api<T>(
  url: string,
  init: { method?: string; body?: unknown; signal?: AbortSignal } = {},
): Promise<T> {
  const res = await fetch(url, {
    method: init.method ?? "GET",
    headers: init.body !== undefined ? { "content-type": "application/json" } : undefined,
    body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
    signal: init.signal,
  });
  // Empty bodies and platform error pages (e.g. a function timeout) aren't JSON.
  const data = await res.json().catch(() => null);
  if (!res.ok && res.status !== 409)
    throw new Error(data?.error?.message ?? `Request failed (${res.status})`);
  return data as T;
}
