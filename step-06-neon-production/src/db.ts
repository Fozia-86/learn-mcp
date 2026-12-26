// The one door to Neon, the business database (sales data). Sign-in data stays
// in D1. Tools never import pg themselves: they call withDb().
import { Client } from "pg";

// Open a connection, do the work, and always close it. A Worker can't keep a
// connection for the next request, so each piece of work gets its own. Online that
// is quick: the string points at Hyperdrive, which lends one of the connections it
// keeps open to Neon, and "closing" here only hands it back to that pool.
export async function withDb<T>(databaseUrl: string, work: (db: Client) => Promise<T>): Promise<T> {
  const db = new Client({ connectionString: databaseUrl, connectionTimeoutMillis: 10_000 });
  // If Neon drops the connection, pg emits an "error" event. With no listener
  // it would crash the request as an unhandled error, so we log it instead.
  // Only the message: never log the connection string, it holds the password.
  db.on("error", (error) => console.error("Neon connection error:", error.message));
  try {
    await db.connect();
    return await work(db);
  } finally {
    // Runs whether the work succeeded or failed. A failed close must not hide
    // the real result, so it is only logged.
    await db.end().catch((error: Error) => console.error("Closing Neon failed:", error.message));
  }
}
