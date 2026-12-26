// forTenant: the only way a tool reaches Neon. One tool call, one transaction,
// one company. Tools never open a connection or choose a company themselves.
import { env } from "cloudflare:workers";
import type { Client } from "pg";
import { companyTransaction, withDb } from "./db";
import type { Identity } from "./identity";

// who comes from the verified token (src/index.ts), never from a tool's input.
// readOnly: Postgres itself refuses any INSERT, UPDATE or DELETE inside.
export function forTenant<T>(
  who: Pick<Identity, "orgId">,
  work: (db: Client) => Promise<T>,
  options: { readOnly?: boolean } = {},
): Promise<T> {
  return withDb(env.HYPERDRIVE.connectionString, (db) => companyTransaction(db, who.orgId, () => work(db), options));
}
