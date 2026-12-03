import { defineConfig } from "vitest/config";
import path from "node:path";

const alias = { "@": path.resolve(import.meta.dirname, "src") };

export default defineConfig({
  resolve: { alias },
  test: {
    coverage: {
      provider: "v8",
      include: [
        "src/lib/**",
        "src/domain/**",
        "src/repositories/**",
        "src/services/**",
        "src/app/api/**",
        "src/backtest/**",
        "src/eval/**",
        "src/mcp/**",
        "src/container.ts",
      ],
      exclude: ["src/lib/db/pg.ts", "src/app/api/auth/**", "src/auth.ts"],
      thresholds: { lines: 90, functions: 90, branches: 80, statements: 90 },
    },
    projects: [
      {
        resolve: { alias },
        test: { name: "unit", include: ["tests/unit/**/*.test.ts"], environment: "node" },
      },
      {
        resolve: { alias },
        test: {
          name: "integration",
          include: ["tests/integration/**/*.test.ts"],
          environment: "node",
          setupFiles: ["tests/integration/setup.ts"],
          testTimeout: 30000,
          hookTimeout: 30000,
        },
      },
    ],
  },
});
