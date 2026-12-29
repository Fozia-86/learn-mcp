// Applies the numbered migrations to EVERY tenant database: the shared one, then each
// dedicated one. Deploy new code only when all of them are up to date. Run it with:
//   npm run db:migrate:all -- --env-file <owner file>
//
// The file has one owner connection string per database:
//   DATABASE_URL=...             the shared database
//   DATABASE_URL_MEGA_MART=...   the one behind the binding HYPERDRIVE_MEGA_MART
import { readFileSync } from "node:fs";
import { parseEnv } from "node:util";
import { Client } from "pg";
import { option, runMigrations } from "./migrate.ts";

const SHARED = "DATABASE_URL";

// HYPERDRIVE_MEGA_MART in the tenants table is DATABASE_URL_MEGA_MART in the file.
export const ownerVariable = (binding: string) => binding.replace(/^HYPERDRIVE/, SHARED);

// The bindings that the shared database's tenants table names. Empty before 0007 ran.
async function registeredBindings(sharedUrl: string): Promise<string[]> {
  const db = new Client({ connectionString: sharedUrl });
  await db.connect();
  try {
    const { rows } = await db.query<{ made: boolean; sees_all: boolean }>(
      `SELECT to_regclass('public.tenants') IS NOT NULL AS made,
              (SELECT rolbypassrls OR rolsuper FROM pg_roles WHERE rolname = current_user) AS sees_all`,
    );
    if (!rows[0].made) return [];
    // A role that obeys row-level security would see no companies here, and we would
    // skip their databases without noticing.
    if (!rows[0].sees_all) throw new Error(`${SHARED} must use the owner role: this one can't see every company.`);
    const found = await db.query<{ binding: string }>(
      "SELECT DISTINCT database_binding AS binding FROM tenants WHERE tier = 'dedicated' ORDER BY 1",
    );
    return found.rows.map((row) => row.binding);
  } finally {
    await db.end();
  }
}

// Returns one line per database. One failure doesn't stop the others, so the report
// always covers all of them, and running it again applies only what is missing.
export async function migrateAll(urls: Record<string, string>): Promise<{ report: string[]; failed: boolean }> {
  if (!urls[SHARED]) throw new Error(`The file has no ${SHARED} (the shared database).`);
  // Before changing anything: is any company's database missing from the file?
  const missing = (await registeredBindings(urls[SHARED])).map(ownerVariable).filter((name) => !urls[name]);
  if (missing.length) throw new Error(`Nothing was changed. The tenants table also needs: ${missing.join(", ")}`);

  const report: string[] = [];
  let failed = false;
  for (const name of [SHARED, ...Object.keys(urls).filter((key) => key !== SHARED).sort()]) {
    try {
      // The host names the Neon branch. It holds no password, so it is safe to show.
      const where = `${name} (${new URL(urls[name]).hostname})`;
      const { applied, skipped } = await runMigrations(urls[name]);
      report.push(`${where}: ${applied.length} applied, ${skipped.length} already applied`);
    } catch (error) {
      failed = true;
      report.push(`${name}: FAILED. ${(error as Error).message}`);
    }
  }
  return { report, failed };
}

if (import.meta.main) {
  try {
    const file = option("--env-file") ?? ".env.owner";
    const lines = Object.entries(parseEnv(readFileSync(file, "utf8")));
    const urls = Object.fromEntries(lines.filter(([name, url]) => name.startsWith(SHARED) && url)) as Record<string, string>;
    const { report, failed } = await migrateAll(urls);
    for (const line of report) console.log(line);
    if (failed) throw new Error("not every database is up to date, so don't deploy yet. Fix the cause and run this again.");
    console.log(`All ${report.length} databases have every migration.`);
  } catch (error) {
    console.error(`Stopped: ${(error as Error).message}`);
    process.exitCode = 1;
  }
}
