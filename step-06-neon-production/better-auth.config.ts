// Used ONLY by Better Auth's CLI (npx auth generate) to read our plugins and
// write the D1 schema. The Worker never imports this file.
// The CLI compares our plugins with a SQLite database and writes only what is
// missing. So we give it an in-memory database (Node's built-in node:sqlite)
// with every migration we already have applied: the next generated file then
// holds just the new tables, such as the SSO plugin's ssoProvider table.
// The secret and URL are placeholders, used only while generating.
import { readdirSync, readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { createAuth } from "./src/auth";

const db = new DatabaseSync(":memory:");
for (const file of readdirSync("migrations").filter((name) => name.endsWith(".sql")).sort()) {
  db.exec(readFileSync(`migrations/${file}`, "utf8"));
}

export const auth = createAuth({
  AUTH_DB: db as unknown as D1Database,
  BETTER_AUTH_SECRET: "cli-only-placeholder-secret-not-used-at-runtime",
  BETTER_AUTH_URL: "http://localhost:5173",
});
