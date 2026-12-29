// Cloudflare config (cf 1.0): tells Cloudflare how to build and run this Worker.
// It replaces wrangler.jsonc, and it is TypeScript, so a typo is a type error.
import { bindings, defineConfig } from "cf/config";
// Importing the entry point (cf reads only its path) lets cf work out the
// Worker's types, such as env.AUTH_DB and the exports the tests call.
import * as entrypoint from "./src/index.ts" with { type: "cf-worker" };

export default defineConfig(({ mode }) => ({
  worker: {
    name: "learn-mcp-step-08",
    // Today's date in UTC when this step was created. Node.js compatibility is
    // on by default for dates from 2026-08-04, so no nodejs_compat flag.
    compatibilityDate: "2026-12-28",
    entrypoint,
    observability: { enabled: true },
    env: {
      // Cloudflare D1: the sign-in database (users, sessions, companies and
      // the AI apps that connected). Used only for auth data.
      // This step has its own database, learn-mcp-step-08-auth. The code
      // reaches it as env.AUTH_DB. The id is not a secret.
      AUTH_DB: bindings.d1({ id: "0ea217bf-0f31-48f6-91e9-5380abb5847f" }),
      // The server's public address. Better Auth builds its URLs and every
      // token's issuer and audience from it. `cf dev` runs in "development"
      // mode on http://localhost:5173; a deploy uses the workers.dev address.
      BETTER_AUTH_URL: bindings.text(
        mode === "development" ? "http://localhost:5173" : "https://learn-mcp-step-08.fozia-dev.workers.dev",
      ),
      // Signs sessions and the sign-in pages' query. A secret: set it with
      // cf workers secrets update BETTER_AUTH_SECRET, and in .dev.vars locally.
      BETTER_AUTH_SECRET: bindings.secret(),
      // Neon Postgres, the business database, reached through Hyperdrive, which
      // keeps connections open and lends one to each request. The Hyperdrive
      // config at Cloudflare holds the connector role's password, so this Worker
      // needs no database secret. The id is not a secret. Locally, cf dev connects
      // straight to the dev branch with the string in .env (see .env.example).
      HYPERDRIVE: bindings.hyperdrive({ id: "e7c47758e1eb4ab9a62bd18c360c537d" }),
      // A company with its own Neon database (the dedicated tier) has its own Hyperdrive
      // config. The tenants table says which company uses it; src/router.ts looks it up.
      HYPERDRIVE_MEGA_MART: bindings.hyperdrive({ id: "855f4872943843b7af4c4c1c7e8bd126" }),
      // Workers KV: short-lived copies of each company's settings, under org:<orgId>:settings.
      // The real settings are in Neon.
      SETTINGS_CACHE: bindings.kv({ id: "582a33faaf134103ac32b1d179cab682" }),
      // Workers AI: the model that turns text into embeddings (src/embed.ts). It runs at
      // Cloudflare even under cf dev, so local use counts toward the daily free allowance.
      AI: bindings.ai(),
      EMBEDDER: bindings.text("workers-ai"), // the tests set it to "test"
    },
  },
}));
