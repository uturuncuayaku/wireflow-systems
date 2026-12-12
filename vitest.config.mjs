import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    fileParallelism: true,
    maxWorkers: 8,
    globalSetup: ["./src/tests/global-setup.ts"],
  },
});
