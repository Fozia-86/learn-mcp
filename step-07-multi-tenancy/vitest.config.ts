// Vitest runs the tests inside the real Workers runtime (workerd), using
// the same cloudflare.config.ts as `cf dev` (config: true).
import path from "node:path";
import { defineConfig } from "vitest/config";
import { cloudflareTest, readD1Migrations } from "@cloudflare/vitest-plugin";

export default defineConfig(async () => {
  // The D1 auth schema, read in Node.js and applied to each test's local D1
  // by test/apply-migrations.ts. Tests never touch the real database.
  const migrations = await readD1Migrations(path.join(import.meta.dirname, "migrations"));

  return {
    plugins: [
      cloudflareTest(({ inject }) => ({
        config: true,
        miniflare: {
          // Test-only values, so the tests don't need your .dev.vars.
          // http is allowed only on localhost, which is why the tests use it.
          bindings: {
            TEST_MIGRATIONS: migrations,
            BETTER_AUTH_SECRET: "test-only-secret-at-least-32-characters-long",
            BETTER_AUTH_URL: "http://localhost",
            // The database that test/neon-setup.ts made for this run, as its owner.
            TEST_OWNER_URL: inject("ownerUrl"),
            TEST_DEDICATED_OWNER_URL: inject("dedicatedOwnerUrl"),
          },
        },
      })),
    ],
    test: {
      globalSetup: ["./test/neon-setup.ts"],
      setupFiles: ["./test/apply-migrations.ts"],
      // The first test in each file also starts the Workers runtime and loads
      // the server, which took over 4 seconds on a Windows PC (Vitest's default
      // limit is 5). 15 seconds leaves room for that cold start; it skips no check.
      testTimeout: 15_000,
    },
  };
});
