// Step 06 instruction 3: the Worker's database role can serve customers and
// nothing more. Every check asks Postgres itself, through the HYPERDRIVE binding.
import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { withDb } from "../src/db";

// Run statements as the connector, then undo them, so no test leaves rows behind.
const asConnector = (...statements: string[]) =>
  withDb(env.HYPERDRIVE.connectionString, async (db) => {
    await db.query("BEGIN");
    try {
      let rows: Record<string, unknown>[] = [];
      for (const sql of statements) rows = (await db.query(sql)).rows;
      return rows;
    } finally {
      await db.query("ROLLBACK");
    }
  });

describe("the connector role", () => {
  it("has no way to skip row-level security", async () => {
    const [role] = await asConnector(
      `SELECT current_user AS name, rolsuper, rolbypassrls, rolcreaterole, rolcreatedb,
              (SELECT COUNT(*)::int FROM pg_auth_members WHERE member = pg_roles.oid) AS joined_roles
         FROM pg_roles WHERE rolname = current_user`,
    );
    expect(role).toEqual({
      name: "sales_connector",
      rolsuper: false,
      rolbypassrls: false,
      rolcreaterole: false,
      rolcreatedb: false,
      joined_roles: 0, // a console-made role would be in neon_superuser
    });
  });

  it("owns no table, because an owner may change it", async () => {
    const [{ owned }] = await asConnector("SELECT COUNT(*)::int AS owned FROM pg_tables WHERE tableowner = current_user");
    expect(owned).toBe(0);
  });

  it("can read and write business rows", async () => {
    const rows = await asConnector(
      "SELECT set_config('app.tenant_id', 'org_role_test', true)",
      "INSERT INTO categories (org_id, name) VALUES ('org_role_test', 'Toys')",
      "UPDATE categories SET name = 'Games' WHERE org_id = 'org_role_test'",
      "SELECT name FROM categories WHERE org_id = 'org_role_test'",
    );
    expect(rows).toEqual([{ name: "Games" }]);
  });

  it.each([
    ["create a table", "CREATE TABLE sneaky (id int)", "permission denied for schema public"],
    ["change a table", "ALTER TABLE orders ADD COLUMN sneaky int", "must be owner of table orders"],
    ["drop a table", "DROP TABLE order_items", "must be owner of table order_items"],
    ["empty a table", "TRUNCATE order_items", "permission denied for table order_items"],
    ["change the old spreadsheet", "DELETE FROM staging.flat_sales", "permission denied for table flat_sales"],
    ["read the migrations record", "SELECT * FROM schema_migrations", "permission denied for table schema_migrations"],
  ])("can't %s", async (_what, sql, error) => {
    await expect(asConnector(sql)).rejects.toThrow(error);
  });
});
