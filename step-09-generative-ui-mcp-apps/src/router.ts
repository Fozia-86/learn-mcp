// The tenant router: which database holds this company's sales? The only file that
// knows there is more than one. src/tenant.ts calls it; tools never do.
import { env } from "cloudflare:workers";
import { companyTransaction, withDb } from "./db";

// Where a company's sales data lives: with others, or in a database of its own.
export type Tier = "shared" | "dedicated";

export interface Placement {
  tier: Tier;
  database: string; // a Hyperdrive binding's name in cloudflare.config.ts
}

const SHARED = "HYPERDRIVE";

// Look the company up in the tenants table, which is in the shared database.
// A company with no row is an ordinary one: shared. An error is NOT "no row": it is
// thrown, because guessing "shared" could write a company's data in the wrong place.
export async function findPlacement(orgId: string): Promise<Placement> {
  const { rows } = await withDb(
    connectionString(SHARED),
    (db) =>
      companyTransaction(
        db,
        orgId,
        () => db.query<{ tier: Tier; database_binding: string | null }>("SELECT tier, database_binding FROM tenants WHERE org_id = $1", [orgId]),
        { readOnly: true },
      ),
    `org:${orgId} on ${SHARED}`,
  );
  const row = rows[0];
  if (!row || row.tier === "shared") return { tier: "shared", database: SHARED };
  // The table's CHECK rule makes sure a dedicated company names its own binding.
  return { tier: "dedicated", database: row.database_binding! };
}

// The connection for a binding. A missing one stops the call. It must never fall back
// to the shared database: the company's contract says its data is not kept there.
export function connectionString(binding: string): string {
  const url = (env as unknown as Record<string, Partial<Hyperdrive> | undefined>)[binding]?.connectionString;
  if (!url) throw new MissingDatabase(binding);
  return url;
}

// Its own name, so the logs say what is wrong (logFailure prints an error's name).
export class MissingDatabase extends Error {
  constructor(binding: string) {
    super(`No Hyperdrive binding called ${binding}. Add it to cloudflare.config.ts and deploy.`);
    this.name = `MissingDatabase ${binding}`;
  }
}
