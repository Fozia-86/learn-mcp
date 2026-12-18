// Vitest runs the tests inside the real Workers runtime (workerd), using
// the same cloudflare.config.ts as `cf dev` (config: true).
import { defineConfig } from "vitest/config";
import { cloudflareTest } from "@cloudflare/vitest-plugin";

export default defineConfig({
  plugins: [cloudflareTest({ config: true })],
});
