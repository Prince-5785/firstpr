import { describe, expect, it } from "vitest";
import { buildProductionContainer } from "@/container";
import { getConfig } from "@/lib/config";

describe("production container", () => {
  it("wires real adapters; AI and email fail clearly when not configured", async () => {
    const c = await buildProductionContainer(
      getConfig({
        DATABASE_URL: "postgres://u:p@localhost:5432/x",
        LOG_LEVEL: "silent",
      } as unknown as NodeJS.ProcessEnv),
    );
    expect(c.llm.model).toBe("none");
    await expect(c.llm.generate({} as never)).rejects.toThrow("ANTHROPIC_API_KEY");
    await expect(c.mailer.send({ to: "a", subject: "s", html: "", text: "" })).rejects.toThrow(
      "RESEND_API_KEY",
    );
    expect(c.github("t").authenticated).toBe(true);
    expect(c.github().authenticated).toBe(false);
    await c.db.close();
  });

  it("uses Claude and Resend when keys are present", async () => {
    const c = await buildProductionContainer(
      getConfig({
        DATABASE_URL: "postgres://u:p@localhost:5432/x",
        ANTHROPIC_API_KEY: "sk-test",
        RESEND_API_KEY: "re_test",
        LOG_LEVEL: "silent",
      } as unknown as NodeJS.ProcessEnv),
    );
    expect(c.llm.model).toBe("claude-opus-5-5");
    await c.db.close();
  });

  it("requires DATABASE_URL", async () => {
    await expect(buildProductionContainer(getConfig({} as unknown as NodeJS.ProcessEnv))).rejects.toThrow(
      "DATABASE_URL",
    );
  });
});
