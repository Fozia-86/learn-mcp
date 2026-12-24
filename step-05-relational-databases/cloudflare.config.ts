// Cloudflare config (cf 1.0): tells Cloudflare how to build and run this Worker.
// It replaces wrangler.jsonc, and it is TypeScript, so a typo is a type error.
import { bindings, defineConfig } from "cf/config";
// Importing the entry point (cf reads only its path) lets cf work out the
// Worker's types, such as env.NOTES and the exports the tests call.
import * as entrypoint from "./src/index.ts" with { type: "cf-worker" };

export default defineConfig(({ mode }) => ({
  worker: {
    name: "learn-mcp-step-05",
    // Today's date in UTC when this step was created. Node.js compatibility is
    // on by default for dates from 2026-08-04, so no nodejs_compat flag.
    compatibilityDate: "2026-12-24",
    entrypoint,
    observability: { enabled: true },
    env: {
      // Workers KV, copied from step 04 so the notes tools and their tests still
      // run while we build. Sales data in Neon replaces them, and this binding is
      // removed before the first deploy, so the id is a placeholder on purpose.
      NOTES: bindings.kv({ id: "00000000000000000000000000000000" }),
      // Cloudflare D1: the sign-in database (users, sessions, companies and
      // the AI apps that connected). Used only for auth data.
      // This step has its own database, learn-mcp-step-05-auth. The code
      // reaches it as env.AUTH_DB. The id is not a secret.
      AUTH_DB: bindings.d1({ id: "b80956f6-8f3c-477e-8547-ca9ff077c233" }),
      // The server's public address. Better Auth builds its URLs and every
      // token's issuer and audience from it. `cf dev` runs in "development"
      // mode on http://localhost:5173; a deploy uses the workers.dev address.
      BETTER_AUTH_URL: bindings.text(
        mode === "development" ? "http://localhost:5173" : "https://learn-mcp-step-05.fozia-dev.workers.dev",
      ),
      // Signs sessions and the sign-in pages' query. A secret: set it with
      // cf workers secrets update BETTER_AUTH_SECRET, and in .dev.vars locally.
      BETTER_AUTH_SECRET: bindings.secret(),
      // Neon Postgres, the business database: its connection string holds a
      // password, so it is a secret too. The deployed Worker uses the step-05
      // branch; .dev.vars points at step-05-dev. Step 6 replaces it with Hyperdrive.
      DATABASE_URL: bindings.secret(),
    },
  },
}));
