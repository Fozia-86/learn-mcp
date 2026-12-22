// Vitest runs the tests inside the real Workers runtime (workerd), using
// the same cloudflare.config.ts as `cf dev` (config: true).
import { defineConfig } from "vitest/config";
import { cloudflareTest } from "@cloudflare/vitest-plugin";

export default defineConfig({
  plugins: [cloudflareTest({ config: true })],
  test: {
    // The first test in each file also starts the Workers runtime and loads
    // the server, which took over 4 seconds on a Windows PC (Vitest's default
    // limit is 5). 15 seconds leaves room for that cold start; it skips no check.
    testTimeout: 15_000,
  },
});
