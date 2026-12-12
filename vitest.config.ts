import { defineConfig } from "vitest/config";

// Unit tests for plain logic (no browser): src/**/*.test.ts and scripts/**/*.test.mjs, run in Node.
export default defineConfig({
  test: {
    include: ["src/**/*.test.ts", "scripts/**/*.test.mjs"],
    environment: "node",
  },
});
