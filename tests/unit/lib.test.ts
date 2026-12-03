import { describe, expect, it } from "vitest";
import { mapLimit, systemClock, utcDay } from "@/lib/async";
import { adminGithubIds, getConfig, requireValue, resetConfigForTests } from "@/lib/config";
import { decryptSecret, encryptSecret, signValue, verifySignature } from "@/lib/crypto";
import { AppError, badRequest, forbidden, notFound, unauthorized } from "@/lib/errors";
import { createLogger } from "@/lib/logger";
import { createResendMailer, disabledMailer } from "@/lib/mailer";

const KEY = Buffer.alloc(32, 1).toString("base64");

describe("crypto", () => {
  it("round-trips and uses a fresh IV each time", () => {
    const a = encryptSecret("gho_secret", KEY);
    const b = encryptSecret("gho_secret", KEY);
    expect(a).not.toBe(b);
    expect(a).not.toContain("gho_secret");
    expect(decryptSecret(a, KEY)).toBe("gho_secret");
  });
  it("rejects tampering, a wrong key, malformed input and bad key sizes", () => {
    const enc = Buffer.from(encryptSecret("x", KEY), "base64");
    enc[enc.length - 1] = (enc[enc.length - 1] as number) ^ 1;
    expect(() => decryptSecret(enc.toString("base64"), KEY)).toThrow();
    expect(() => decryptSecret(encryptSecret("x", KEY), Buffer.alloc(32, 2).toString("base64"))).toThrow();
    expect(() => decryptSecret("abc", KEY)).toThrow("malformed");
    expect(() => encryptSecret("x", Buffer.alloc(16).toString("base64"))).toThrow("32 bytes");
  });
  it("signs and verifies", () => {
    const sig = signValue("unsub:1", "s");
    expect(verifySignature("unsub:1", sig, "s")).toBe(true);
    expect(verifySignature("unsub:2", sig, "s")).toBe(false);
    expect(verifySignature("unsub:1", "short", "s")).toBe(false);
  });
});

describe("config", () => {
  it("applies defaults and validates", () => {
    const c = getConfig({} as unknown as NodeJS.ProcessEnv);
    expect(c.LLM_MODEL).toBeUndefined();
    expect(c.LLM_PROVIDER).toBeUndefined();
    expect(c.BRIEFING_DAILY_LIMIT).toBe(10);
    expect(() => getConfig({ BRIEFING_DAILY_LIMIT: "-1" } as unknown as NodeJS.ProcessEnv)).toThrow();
  });
  it("caches process.env parsing and can reset", () => {
    resetConfigForTests();
    expect(getConfig()).toBe(getConfig());
    resetConfigForTests();
  });
  it("requireValue and adminGithubIds", () => {
    const c = getConfig({ ADMIN_GITHUB_IDS: " 123, 456 ,,alice" } as unknown as NodeJS.ProcessEnv);
    expect(() => requireValue(c, "DATABASE_URL")).toThrow("DATABASE_URL");
    expect(requireValue(c, "APP_URL")).toBe("http://localhost:3000");
    expect(getConfig({ LLM_PROVIDER: "" } as unknown as NodeJS.ProcessEnv).LLM_PROVIDER).toBeUndefined();
    const blank = getConfig({ AUTH_SECRET: "", APP_URL: "" } as unknown as NodeJS.ProcessEnv);
    expect(blank.AUTH_SECRET).toBeUndefined();
    expect(blank.APP_URL).toBe("http://localhost:3000");
    expect(() => getConfig({ LLM_PROVIDER: "gpt" } as unknown as NodeJS.ProcessEnv)).toThrow();
    // Logins are ignored: only numeric GitHub ids count.
    expect([...adminGithubIds(c)]).toEqual(["123", "456"]);
  });
});

describe("errors", () => {
  it("map codes to HTTP status", () => {
    expect(badRequest("x").status).toBe(400);
    expect(unauthorized().status).toBe(401);
    expect(forbidden().status).toBe(403);
    expect(notFound().status).toBe(404);
    expect(new AppError("rate_limited", "x").status).toBe(429);
    expect(new AppError("upstream_error", "x").status).toBe(502);
    expect(new AppError("conflict", "x").status).toBe(409);
    expect(new AppError("internal", "x").status).toBe(500);
  });
});

describe("logger", () => {
  it("writes JSON lines at or above the level, with child fields and serialized errors", () => {
    const lines: string[] = [];
    const log = createLogger("info", { app: "t" }, (l) => lines.push(l)).child({ req: 1 });
    log.debug("hidden");
    log.info("hello", { n: 1 });
    log.error("boom", { err: new Error("bad") });
    log.warn("w");
    expect(lines).toHaveLength(3);
    const first = JSON.parse(lines[0] as string);
    expect(first).toMatchObject({ level: "info", msg: "hello", app: "t", req: 1, n: 1 });
    expect(JSON.parse(lines[1] as string).err.message).toBe("bad");
  });
  it("silent logs nothing; default writer is stdout", () => {
    const lines: string[] = [];
    createLogger("silent", {}, (l) => lines.push(l)).error("x");
    expect(lines).toEqual([]);
    expect(() => createLogger("silent").info("x")).not.toThrow();
  });
});

describe("async helpers", () => {
  it("mapLimit keeps order and bounds concurrency", async () => {
    let inFlight = 0;
    let max = 0;
    const out = await mapLimit([5, 1, 3, 2], 2, async (x) => {
      inFlight++;
      max = Math.max(max, inFlight);
      await new Promise((r) => setTimeout(r, x));
      inFlight--;
      return x * 10;
    });
    expect(out).toEqual([50, 10, 30, 20]);
    expect(max).toBe(2);
    expect(await mapLimit([], 3, async () => 1)).toEqual([]);
  });
  it("utcDay and systemClock", () => {
    expect(utcDay(new Date("2026-03-04T23:59:00Z"))).toBe("2026-03-04");
    expect(systemClock.now()).toBeInstanceOf(Date);
  });
});

describe("mailer", () => {
  it("posts to Resend", async () => {
    const calls: { url: string; init: RequestInit }[] = [];
    const m = createResendMailer("key", "From <a@b.c>", (async (url: string, init: RequestInit) => {
      calls.push({ url, init });
      return new Response("{}", { status: 200 });
    }) as unknown as typeof fetch);
    await m.send({ to: "x@y.z", subject: "s", html: "<p>h</p>", text: "h" });
    expect(calls[0]?.url).toBe("https://api.resend.com/emails");
    expect(JSON.parse(String(calls[0]?.init.body))).toMatchObject({ to: ["x@y.z"], from: "From <a@b.c>" });
  });
  it("throws on provider errors and when disabled", async () => {
    const m = createResendMailer(
      "key",
      "f",
      (async () => new Response("", { status: 500 })) as unknown as typeof fetch,
    );
    await expect(m.send({ to: "a", subject: "s", html: "", text: "" })).rejects.toThrow("500");
    await expect(disabledMailer.send({ to: "a", subject: "s", html: "", text: "" })).rejects.toThrow(
      "not configured",
    );
  });
});
