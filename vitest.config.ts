import { defineConfig } from "vitest/config";

// Unit tests for plain logic (no browser): src/**/*.test.ts, scripts/**/*.test.mjs and the website's site/src/**/*.test.ts, run in Node.
export default defineConfig({
  test: {
    include: ["src/**/*.test.ts", "scripts/**/*.test.mjs", "site/src/**/*.test.ts"],
    environment: "node",
  },
});
