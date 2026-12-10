// Vitest runs the tests inside the real Workers runtime (workerd), using
// the same wrangler.jsonc as `wrangler dev`.
import { defineConfig } from "vitest/config";
import { cloudflareTest } from "@cloudflare/vitest-plugin";

export default defineConfig({
  plugins: [cloudflareTest({ wrangler: { configPath: "./wrangler.jsonc" } })],
});
