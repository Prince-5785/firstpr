import { afterEach, describe, expect, it, vi } from "vitest";
import { api } from "@/components/api";

const respond = (body: string, status: number) =>
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => new Response(body, { status })),
  );

afterEach(() => vi.unstubAllGlobals());

describe("api (browser fetch helper)", () => {
  it("returns JSON, and null for an empty body", async () => {
    respond('{"ok":true}', 200);
    expect(await api("/x")).toEqual({ ok: true });
    respond("", 200);
    expect(await api("/x")).toBeNull();
  });

  it("throws the API's message, or the status when the error page isn't JSON", async () => {
    respond('{"error":{"code":"bad_request","message":"Use owner/repo"}}', 400);
    await expect(api("/x")).rejects.toThrow("Use owner/repo");
    respond("An error occurred with your deployment\n\nFUNCTION_INVOCATION_TIMEOUT", 504);
    await expect(api("/x")).rejects.toThrow("Request failed (504)");
  });
});
