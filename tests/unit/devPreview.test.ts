import { afterEach, describe, expect, it, vi } from "vitest";
import PreviewPage from "@/app/dev/preview/page";

afterEach(() => vi.unstubAllEnvs());

describe("/dev/preview", () => {
  it("404s in production", () => {
    vi.stubEnv("NODE_ENV", "production");
    try {
      PreviewPage();
      expect.unreachable();
    } catch (e) {
      expect((e as { digest?: string }).digest).toMatch(/^NEXT_HTTP_ERROR_FALLBACK;404/);
    }
  });

  it("renders outside production", () => {
    vi.stubEnv("NODE_ENV", "development");
    expect(PreviewPage()).toBeTruthy();
  });
});
