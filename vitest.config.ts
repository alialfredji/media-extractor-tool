import { defineConfig } from "vitest/config";
export default defineConfig({
  test: {
    include: [
      "packages/**/*.test.ts",
      "apps/server/**/*.test.ts",
      "tests/**/*.test.ts",
    ],
    testTimeout: 30000,
  },
});
