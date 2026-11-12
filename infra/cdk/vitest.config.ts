import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    globals: false,
    include: ["test/**/*.test.ts"],
    // Synthesizing a stack takes a few seconds; the first import of aws-cdk-lib is slower still.
    testTimeout: 120_000,
    hookTimeout: 120_000,
  },
});
