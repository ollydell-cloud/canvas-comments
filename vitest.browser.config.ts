import { defineConfig } from "vitest/config";

// The app in Chrome, on the real server (browser-tests/): `npm run build` first, as it opens dist/client.
export default defineConfig({
  test: {
    include: ["browser-tests/**/*.test.ts"],
    environment: "node",
    testTimeout: 40_000,
    hookTimeout: 60_000,
    // As long as shows() waits: CI's machine can take over a second for what's instant here.
    expect: { poll: { timeout: 10_000 } },
    // Each file has a server and a Chrome of its own: more at once than this only makes each slower.
    maxWorkers: 2,
  },
});
