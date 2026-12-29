// Copies the demo company's sales into another company, so that a signed-in
// user of that company has data to ask about. Used by scripts/seed.ts and tests.
import type { Client } from "pg";
import { setCompany } from "../src/db.ts";

export const DEMO_ORG = "org_demo";

// Each table with its columns after org_id. Parents come before children, so
// every foreign key already has a row to point at.
const TABLES = [
  ["customers", "customer_id, name, email, city"],
  ["categories", "category_id, name"],
  ["products", "product_id, category_id, name, price, description"],
  ["orders", "order_id, customer_id, order_date"],
  ["order_items", "order_id, product_id, quantity, unit_price"],
  // The messy sheet too, so compare_designs has both designs to compare.
  [
    "staging.flat_sales",
    "order_id, order_date, customer_name, customer_email, customer_city, product_name, category, price, quantity",
  ],
] as const;

// Returns how many rows were copied into each table. All of it, or none.
export async function seedCompany(db: Client, orgId: string): Promise<Record<string, number>> {
  if (!orgId || orgId === DEMO_ORG) throw new Error("Give your own company's ID, not the demo company's.");
  const copied: Record<string, number> = {};
  await db.query("BEGIN");
  try {
    // Row-level security shows one company at a time, even to the owner. So read
    // the demo company's rows first, then switch to yours and write them.
    await setCompany(db, DEMO_ORG);
    const demo: string[] = [];
    // Table and column names come from the fixed list above, never from input.
    for (const [table, columns] of TABLES) {
      const { rows } = await db.query<{ data: string }>(
        `SELECT json_agg(t)::text AS data FROM (SELECT ${columns} FROM ${table} WHERE org_id = $1) AS t`,
        [DEMO_ORG],
      );
      demo.push(rows[0].data ?? "[]");
    }

    await setCompany(db, orgId);
    const existing = await db.query("SELECT 1 FROM customers WHERE org_id = $1 LIMIT 1", [orgId]);
    if (existing.rowCount) throw new Error("This company already has sales data, so nothing was copied.");
    for (const [index, [table, columns]] of TABLES.entries()) {
      // The company ID and the rows are values, so they travel as parameters. The
      // same customer_id in two companies is fine: org_id is part of the key.
      const result = await db.query(
        `INSERT INTO ${table} (org_id, ${columns}) SELECT $1, ${columns} FROM json_populate_recordset(NULL::${table}, $2)`,
        [orgId, demo[index]],
      );
      copied[table] = result.rowCount ?? 0;
    }
    await db.query("COMMIT");
  } catch (error) {
    await db.query("ROLLBACK");
    throw error;
  }
  return copied;
}
