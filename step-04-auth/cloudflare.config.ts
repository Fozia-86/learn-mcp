// Cloudflare config (cf 1.0): tells Cloudflare how to build and run this Worker.
// It replaces wrangler.jsonc, and it is TypeScript, so a typo is a type error.
import { bindings, defineConfig } from "cf/config";
// Importing the entry point (cf reads only its path) lets cf work out the
// Worker's types, such as env.NOTES and the exports the tests call.
import * as entrypoint from "./src/index.ts" with { type: "cf-worker" };

export default defineConfig(({ mode }) => ({
  worker: {
    name: "learn-mcp-step-04",
    // Today's date in UTC when this step was created. Node.js compatibility is
    // on by default for dates from 2026-08-04, so no nodejs_compat flag.
    compatibilityDate: "2026-12-22",
    entrypoint,
    observability: { enabled: true },
    env: {
      // Workers KV: where the notes live. This step has its own namespace,
      // learn-mcp-step-04-notes, so step 03 keeps its notes while it is graded.
      // The code reaches it as env.NOTES. The id is not a secret.
      NOTES: bindings.kv({ id: "137331ab30b742ab85db52c9aef5a24f" }),
      // Cloudflare D1: the sign-in database (users, sessions, companies and
      // the AI apps that connected). Used only for auth data; notes stay in KV.
      // This step has its own database, learn-mcp-step-04-auth. The code
      // reaches it as env.AUTH_DB. The id is not a secret.
      AUTH_DB: bindings.d1({ id: "0590d172-e06d-42ab-9f0a-def73dedb10a" }),
      // The server's public address. Better Auth builds its URLs and every
      // token's issuer and audience from it. `cf dev` runs in "development"
      // mode on http://localhost:5173; a deploy uses the workers.dev address.
      BETTER_AUTH_URL: bindings.text(
        mode === "development" ? "http://localhost:5173" : "https://learn-mcp-step-04.fozia-dev.workers.dev",
      ),
      // Signs sessions and the sign-in pages' query. A secret: set it with
      // cf workers secrets update BETTER_AUTH_SECRET, and in .dev.vars locally.
      BETTER_AUTH_SECRET: bindings.secret(),
    },
  },
}));
