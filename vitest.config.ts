import { defineConfig } from "vitest/config";

// Unit tests for plain logic (no browser): src/**/*.test.ts, run in Node.
export default defineConfig({
  test: {
    include: ["src/**/*.test.ts"],
    environment: "node",
  },
});
