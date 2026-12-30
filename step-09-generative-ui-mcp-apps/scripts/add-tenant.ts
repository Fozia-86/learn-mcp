// Writes one company into the tenants table: "this company has its own database". Run it with:
//   npm run db:tenant -- --org <company ID> --binding HYPERDRIVE_MEGA_MART --env-file <owner file>
// It checks first, and changes nothing if a check fails.
import { Client } from "pg";
import { setCompany } from "../src/db.ts";
import { ownerVariable } from "./migrate-all.ts";
import { databaseUrlFrom, option } from "./migrate.ts";

async function withOwner<T>(url: string, work: (db: Client) => Promise<T>): Promise<T> {
  const db = new Client({ connectionString: url });
  await db.connect();
  try {
    return await work(db);
  } finally {
    await db.end();
  }
}
const migrationsOf = (db: Client) =>
  db.query<{ name: string }>("SELECT name FROM schema_migrations ORDER BY name").then(({ rows }) => rows.map((row) => row.name).join());

export async function addDedicatedTenant(orgId: string, binding: string, sharedUrl: string, dedicatedUrl: string): Promise<void> {
  if (sharedUrl === dedicatedUrl) throw new Error("Both connection strings open the same database.");
  const dedicated = await withOwner(dedicatedUrl, migrationsOf);
  await withOwner(sharedUrl, async (db) => {
    if ((await migrationsOf(db)) !== dedicated) throw new Error("The two databases don't have the same migrations. Run db:migrate:all first.");
    await db.query("BEGIN");
    try {
      await setCompany(db, orgId);
      // Rows left behind would vanish from the company's view, so moving them comes first.
      const left = await db.query("SELECT 1 FROM customers WHERE org_id = $1 UNION ALL SELECT 1 FROM orders WHERE org_id = $1 LIMIT 1", [orgId]);
      if (left.rowCount) throw new Error("This company already has sales in the shared database. Move them first.");
      const taken = await db.query("SELECT 1 FROM tenants WHERE database_binding = $1 AND org_id <> $2", [binding, orgId]);
      if (taken.rowCount) throw new Error(`${binding} already belongs to another company.`);
      await db.query("INSERT INTO tenants (org_id, tier, database_binding) VALUES ($1, 'dedicated', $2)", [orgId, binding]);
      await db.query("COMMIT");
    } catch (error) {
      await db.query("ROLLBACK");
      throw error;
    }
  });
}

if (import.meta.main) {
  try {
    const [orgId, binding, file] = [option("--org"), option("--binding"), option("--env-file") ?? ".env.owner"];
    if (!orgId || !binding) throw new Error("Add --org <company ID> and --binding HYPERDRIVE_<NAME>");
    await addDedicatedTenant(orgId, binding, databaseUrlFrom(file), databaseUrlFrom(file, ownerVariable(binding)));
    console.log(`${orgId} now uses ${binding}, from its next call on.`);
  } catch (error) {
    console.error(`Stopped: ${(error as Error).message}`);
    process.exitCode = 1;
  }
}
