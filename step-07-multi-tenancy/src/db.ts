// The one door to Neon, the business database (sales data). Sign-in data stays
// in D1. Tools never use this file themselves: they call forTenant() in src/tenant.ts.
import { Client } from "pg";

// Open a connection, do the work, and always close it. A Worker can't keep a
// connection for the next request, so each piece of work gets its own. Online that
// is quick: the string points at Hyperdrive, which lends one of the connections it
// keeps open to Neon, and "closing" here only hands it back to that pool.
// label names the company in the logs, such as "org:<orgId>" (forTenant sends it).
export async function withDb<T>(databaseUrl: string, work: (db: Client) => Promise<T>, label = "no company"): Promise<T> {
  const db = new Client({ connectionString: databaseUrl, connectionTimeoutMillis: 10_000 });
  // If Neon drops the connection, pg emits an "error" event. With no listener
  // it would crash the request as an unhandled error, so we log it instead.
  // Only the message: never log the connection string, it holds the password.
  db.on("error", (error) => console.error(`Neon connection error (${label}):`, error.message));
  try {
    await db.connect();
    return await work(db);
  } finally {
    // Runs whether the work succeeded or failed. A failed close must not hide
    // the real result, so it is only logged.
    await db.end().catch((error: Error) => console.error(`Closing Neon failed (${label}):`, error.message));
  }
}

// Tell Postgres whose rows this transaction may touch: the policies in migration
// 0006 compare every row with app.tenant_id. The company is a parameter ($1), never
// pasted into the SQL. The last true means "for this transaction only", so the next
// call to borrow this pooled connection finds no company set, and sees no rows.
export async function setCompany(db: Client, orgId: string): Promise<void> {
  if (!orgId) throw new Error("No company to set.");
  await db.query("SELECT set_config('app.tenant_id', $1, true)", [orgId]);
}

// One transaction for one company. Everything inside happens, or none of it does:
// if work throws, ROLLBACK undoes every row it had already written.
export async function companyTransaction<T>(
  db: Client,
  orgId: string,
  work: () => Promise<T>,
  { readOnly = false }: { readOnly?: boolean } = {},
): Promise<T> {
  await db.query(readOnly ? "BEGIN TRANSACTION READ ONLY" : "BEGIN");
  try {
    await setCompany(db, orgId);
    // One slow query must not hold a pooled connection for long. LOCAL: for this
    // transaction only, like the company.
    await db.query("SET LOCAL statement_timeout = '10s'");
    const result = await work();
    await db.query("COMMIT");
    return result;
  } catch (error) {
    // If the connection itself broke, ROLLBACK fails too, but then Postgres
    // undoes the transaction on its own. Keep the first, real error.
    await db.query("ROLLBACK").catch(() => {});
    throw error;
  }
}
