// Cloudflare config (cf 1.0): tells Cloudflare how to build and run this Worker.
// It replaces wrangler.jsonc, and it is TypeScript, so a typo is a type error.
import { bindings, defineConfig } from "cf/config";
// Importing the entry point (cf reads only its path) lets cf work out the
// Worker's types, such as env.NOTES and the exports the tests call.
import * as entrypoint from "./src/index.ts" with { type: "cf-worker" };

export default defineConfig({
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
    },
  },
});
