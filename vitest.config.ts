import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["server/test/**/*.test.ts", "src/**/*.test.ts"],
    environment: "node",
    // Some engine tests wait on real retries and timeouts.
    testTimeout: 15_000,
  },
});
