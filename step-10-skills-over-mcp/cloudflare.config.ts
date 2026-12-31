// Cloudflare config (cf 1.0): tells Cloudflare how to build and run this Worker.
// It replaces wrangler.jsonc, and it is TypeScript, so a typo is a type error.
import { bindings, defineConfig } from "cf/config";
// Importing the entry point (cf reads only its path) lets cf work out the
// Worker's types, such as env.AUTH_DB and the exports the tests call.
import * as entrypoint from "./src/index.ts" with { type: "cf-worker" };

export default defineConfig(({ mode }) => ({
  worker: {
    name: "learn-mcp-step-10",
    // Created on 2026-12-31 (UTC), but the pinned local runtime (workerd) knows
    // dates only up to 2026-12-30, so the tests can't start with a later one.
    // Node.js compatibility is on by default from 2026-08-04, so no nodejs_compat flag.
    compatibilityDate: "2026-12-30",
    entrypoint,
    observability: { enabled: true },
    env: {
      // Cloudflare D1: the sign-in database (users, sessions, companies and
      // the AI apps that connected). Used only for auth data.
      // This step has its own database, learn-mcp-step-10-auth. The code
      // reaches it as env.AUTH_DB. The id is not a secret.
      AUTH_DB: bindings.d1({ id: "291a5db6-6524-4ee9-8bbd-3c18554ea8da" }),
      // The server's public address. Better Auth builds its URLs and every
      // token's issuer and audience from it. `cf dev` runs in "development"
      // mode on http://localhost:5173; a deploy uses the workers.dev address.
      BETTER_AUTH_URL: bindings.text(
        mode === "development" ? "http://localhost:5173" : "https://learn-mcp-step-10.fozia-dev.workers.dev",
      ),
      // Signs sessions and the sign-in pages' query. A secret: set it with
      // cf workers secrets update BETTER_AUTH_SECRET, and in .dev.vars locally.
      BETTER_AUTH_SECRET: bindings.secret(),
      // Neon Postgres, the business database, reached through Hyperdrive, which
      // keeps connections open and lends one to each request. The Hyperdrive
      // config at Cloudflare holds the connector role's password, so this Worker
      // needs no database secret. The id is not a secret. Locally, cf dev connects
      // straight to the dev branch with the string in .env (see .env.example).
      HYPERDRIVE: bindings.hyperdrive({ id: "fb7cf909563d466c90eff46bcf7f572d" }),
      // A company with its own Neon database (the dedicated tier) has its own Hyperdrive
      // config. The tenants table says which company uses it; src/router.ts looks it up.
      HYPERDRIVE_MEGA_MART: bindings.hyperdrive({ id: "6628d3dc64134717b702a74a0b4a1d01" }),
      // Workers KV: short-lived copies of each company's settings, under org:<orgId>:settings.
      // The real settings are in Neon.
      SETTINGS_CACHE: bindings.kv({ id: "890996f0cff644d688b44e922f35c21e" }),
      // Workers AI: the model that turns text into embeddings (src/embed.ts). It runs at
      // Cloudflare even under cf dev, so local use counts toward the daily free allowance.
      AI: bindings.ai(),
      EMBEDDER: bindings.text("workers-ai"), // the tests set it to "test"
    },
  },
}));
