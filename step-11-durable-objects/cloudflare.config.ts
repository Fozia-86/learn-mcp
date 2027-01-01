// Cloudflare config (cf 1.0): tells Cloudflare how to build and run this Worker.
// It replaces wrangler.jsonc, and it is TypeScript, so a typo is a type error.
import { bindings, defineConfig, exports } from "cf/config";
// Importing the entry point (cf reads only its path) lets cf work out the
// Worker's types, such as env.AUTH_DB and the exports the tests call.
import * as entrypoint from "./src/index.ts" with { type: "cf-worker" };

export default defineConfig(({ mode }) => ({
  worker: {
    name: "learn-mcp-step-11",
    // Created on 2026-12-31 (UTC), but the pinned local runtime (workerd) knows
    // dates only up to 2026-12-30, so the tests can't start with a later one.
    // Node.js compatibility is on by default from 2026-08-04, so no nodejs_compat flag.
    compatibilityDate: "2026-12-30",
    entrypoint,
    observability: { enabled: true },
    // The Durable Object classes this Worker has. This entry creates UserState on the first
    // deploy, with SQLite storage (the kind the free plan has).
    exports: {
      UserState: exports.durableObject({ storage: "sqlite" }),
    },
    env: {
      // Cloudflare D1: the sign-in database (users, sessions, companies and
      // the AI apps that connected). Used only for auth data.
      // This step has its own database, learn-mcp-step-11-auth. The code
      // reaches it as env.AUTH_DB. The id is not a secret.
      AUTH_DB: bindings.d1({ id: "9f23ec69-c644-4dea-ac66-27c90d0c4fb9" }),
      // The server's public address. Better Auth builds its URLs and every
      // token's issuer and audience from it. `cf dev` runs in "development"
      // mode on http://localhost:5173; a deploy uses the workers.dev address.
      BETTER_AUTH_URL: bindings.text(
        mode === "development" ? "http://localhost:5173" : "https://learn-mcp-step-11.fozia-dev.workers.dev",
      ),
      // Signs sessions and the sign-in pages' query. A secret: set it with
      // cf workers secrets update BETTER_AUTH_SECRET, and in .dev.vars locally.
      BETTER_AUTH_SECRET: bindings.secret(),
      // Neon Postgres, the business database, reached through Hyperdrive, which
      // keeps connections open and lends one to each request. The Hyperdrive
      // config at Cloudflare holds the connector role's password, so this Worker
      // needs no database secret. The id is not a secret. Locally, cf dev connects
      // straight to the dev branch with the string in .env (see .env.example).
      HYPERDRIVE: bindings.hyperdrive({ id: "469b25c2990540209bbf96d018cf2ee4" }),
      // A company with its own Neon database (the dedicated tier) has its own Hyperdrive
      // config. The tenants table says which company uses it; src/router.ts looks it up.
      HYPERDRIVE_MEGA_MART: bindings.hyperdrive({ id: "cd2f5e7736364a28b44932995e981a78" }),
      // Workers KV: short-lived copies of each company's settings, under org:<orgId>:settings.
      // The real settings are in Neon.
      SETTINGS_CACHE: bindings.kv({ id: "d46d988177ac4a308bf9203b7cc78100" }),
      // One small store for each user: the draft order and the count of write calls. The
      // code reaches it as env.USER_STATE, only through userState() in src/user-state.ts.
      USER_STATE: bindings.durableObject({ worker: "learn-mcp-step-11", exportName: "UserState" }),
      // Workers AI: the model that turns text into embeddings (src/embed.ts). It runs at
      // Cloudflare even under cf dev, so local use counts toward the daily free allowance.
      AI: bindings.ai(),
      EMBEDDER: bindings.text("workers-ai"), // the tests set it to "test"
    },
  },
}));
