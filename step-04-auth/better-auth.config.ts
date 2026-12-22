// Used ONLY by Better Auth's CLI (npx auth generate) to read our plugins and
// write the D1 schema. The Worker never imports this file.
// The CLI needs a SQLite database to compare against, so we give it an empty
// one in memory (Node's built-in node:sqlite). It is thrown away afterwards,
// so the generated file creates every table from scratch. The secret and URL
// are placeholders, used only while generating.
import { DatabaseSync } from "node:sqlite";
import { createAuth } from "./src/auth";

export const auth = createAuth({
  AUTH_DB: new DatabaseSync(":memory:") as unknown as D1Database,
  BETTER_AUTH_SECRET: "cli-only-placeholder-secret-not-used-at-runtime",
  BETTER_AUTH_URL: "http://localhost:5173",
});
