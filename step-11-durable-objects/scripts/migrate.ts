// The migration runner: applies db/migrations/*.sql in number order, each file
// once, and records which ones ran. Run it with:
//   npm run db:migrate                          (DATABASE_URL from .env.owner: your dev branch)
//   npm run db:migrate -- --env-file <path>     (DATABASE_URL from another file)
//   add --database DATABASE_URL_MEGA_MART for another line of that file (db:seed and
//   db:connector take it too). For every tenant database at once: npm run db:migrate:all
import { createHash } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { parseEnv } from "node:util";
import { Client } from "pg";
import { DEMO_ORG } from "../db/seed-company.ts";
import { setCompany } from "../src/db.ts";

const MIGRATIONS_DIR = path.join(import.meta.dirname, "..", "db", "migrations");
const FILE_NAME = /^\d{4}_[a-z0-9_]+\.sql$/; // for example 0001_flat_sales.sql

// A fingerprint of the file: change one letter and it changes. Windows and Mac
// end lines differently, so we ignore that difference.
function fingerprint(sql: string): string {
  return createHash("sha256").update(sql.replaceAll("\r\n", "\n")).digest("hex");
}

export async function runMigrations(databaseUrl: string, dir = MIGRATIONS_DIR): Promise<{ applied: string[]; skipped: string[] }> {
  const files = readdirSync(dir).filter((name) => name.endsWith(".sql")).sort();
  const badName = files.find((name) => !FILE_NAME.test(name));
  if (badName) throw new Error(`${badName}: name migrations like 0001_flat_sales.sql`);

  const db = new Client({ connectionString: databaseUrl });
  db.on("error", (error) => console.error("Neon connection error:", error.message));
  await db.connect();
  try {
    // The runner's own table: one row per file that ran. The file name is the
    // primary key, so the same file can't be recorded twice.
    await db.query(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        name       text PRIMARY KEY,
        sha256     text NOT NULL,
        applied_at timestamptz NOT NULL DEFAULT now()
      )`);
    const { rows } = await db.query<{ name: string; sha256: string }>("SELECT name, sha256 FROM schema_migrations");
    const alreadyRan = new Map(rows.map((row) => [row.name, row.sha256]));

    const applied: string[] = [];
    const skipped: string[] = [];
    for (const name of files) {
      const sql = readFileSync(path.join(dir, name), "utf8");
      const sha256 = fingerprint(sql);
      const recorded = alreadyRan.get(name);
      if (recorded === sha256) {
        skipped.push(name);
        continue;
      }
      if (recorded) throw new Error(`${name} has changed since it ran. Undo the edit and add a new migration instead.`);

      // One transaction per file: every statement works, or none of them count.
      try {
        await db.query("BEGIN");
        // From 0006 on, row-level security covers the owner too. A migration that
        // changes rows changes the demo company's, so that company is set first.
        await setCompany(db, DEMO_ORG);
        await db.query(sql);
        await db.query("INSERT INTO schema_migrations (name, sha256) VALUES ($1, $2)", [name, sha256]);
        await db.query("COMMIT");
      } catch (error) {
        await db.query("ROLLBACK");
        throw new Error(`${name} failed and changed nothing: ${(error as Error).message}`, { cause: error });
      }
      applied.push(name);
    }
    return { applied, skipped };
  } finally {
    await db.end();
  }
}

// The value after a flag, such as --env-file <path>, or undefined without the flag.
export function option(name: string): string | undefined {
  const at = process.argv.indexOf(name);
  if (at === -1) return undefined;
  const value = process.argv[at + 1];
  if (!value) throw new Error(`${name} needs a value after it`);
  return value;
}

// The owner role's connection string. Only these scripts use it: the Worker
// connects as sales_connector and never sees it.
// Read DATABASE_URL from a file, so it never appears in a command or a chat.
// variable: another line of the file, such as DATABASE_URL_MEGA_MART (one per dedicated database).
export function databaseUrlFrom(envFile: string, variable = option("--database") ?? "DATABASE_URL"): string {
  const url = parseEnv(readFileSync(envFile, "utf8"))[variable];
  if (!url?.startsWith("postgres")) throw new Error(`${envFile} has no ${variable} that starts with postgresql://`);
  return url;
}

// Runs only from the command line, not when the tests import this file.
if (import.meta.main) {
  try {
    const url = databaseUrlFrom(option("--env-file") ?? ".env.owner");
    // The host names the Neon branch. It holds no password, so it is safe to show.
    console.log(`Database: ${new URL(url).hostname}`);
    const { applied, skipped } = await runMigrations(url);
    for (const name of applied) console.log(`  applied ${name}`);
    console.log(`${applied.length} applied, ${skipped.length} already applied`);
  } catch (error) {
    console.error(`Stopped: ${(error as Error).message}`);
    process.exitCode = 1;
  }
}
