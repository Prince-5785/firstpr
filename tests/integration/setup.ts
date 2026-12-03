import { afterEach, vi } from "vitest";

process.env.TOKEN_ENCRYPTION_KEY ??= Buffer.alloc(32, 7).toString("base64");
process.env.LOG_LEVEL = "silent";

afterEach(() => {
  vi.restoreAllMocks();
});
