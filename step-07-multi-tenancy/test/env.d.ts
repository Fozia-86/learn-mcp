// The test-only bindings added in vitest.config.ts.
import type { D1Migration } from "cloudflare:test";

declare global {
  namespace Cloudflare {
    interface Env {
      TEST_MIGRATIONS: D1Migration[];
      // The owner role, to prepare rows. The tools never use it: they connect as
      // sales_connector through HYPERDRIVE, as the deployed Worker does.
      TEST_OWNER_URL: string;
      TEST_DEDICATED_OWNER_URL: string; // the same, for the dedicated company's database
    }
  }
}
