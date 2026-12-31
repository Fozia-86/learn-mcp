// Step 06 instruction 6: the data matrix. Like a building inspector, it tries every
// door: every table and every tool, acting as one company against another.
import { env } from "cloudflare:workers";
import type { Client } from "pg";
import { beforeAll, describe, expect, it } from "vitest";
import { seedCompany } from "../db/seed-company";
import { companyTransaction, withDb } from "../src/db";
import { callTool, mcp } from "./helpers";
import { signUpAndConnect } from "./oauth";
import { addPolicy, addSecondCompany, MARK, READS, readEverything, WRITES, type User } from "./two-companies";

let ali: User;
let zara: User;
let aliAlone: Record<string, unknown>; // Ali's answers before Zara's company had any data
const MANY_CALLS = 120_000;

beforeAll(async () => {
  ali = await signUpAndConnect("Ali");
  zara = await signUpAndConnect("Zara");
  await withDb(env.TEST_OWNER_URL, async (db) => {
    await seedCompany(db, ali.orgId);
    await db.query("INSERT INTO company_settings (org_id) VALUES ($1)", [ali.orgId]);
    await db.query("INSERT INTO company_playbook (org_id) VALUES ($1)", [ali.orgId]);
    await addPolicy(db, ali.orgId, "Opened items cannot be returned.");
  });
  aliAlone = await readEverything(ali);
  await addSecondCompany(zara.orgId);
}, MANY_CALLS);

const TABLES = ["customers", "categories", "products", "orders", "order_items", "staging.flat_sales", "company_settings", "company_playbook", "policy_documents", "policy_passages"];

// Work as the connector role, with one company set, and undo everything after.
class Undo extends Error {}
async function asCompany<T>(orgId: string, work: (db: Client) => Promise<T>): Promise<T> {
  let result: T;
  await withDb(env.HYPERDRIVE.connectionString, (db) =>
    companyTransaction(db, orgId, async () => {
      result = await work(db);
      throw new Undo();
    }),
  ).catch((error) => {
    if (!(error instanceof Undo)) throw error;
  });
  return result!;
}

describe("every table", () => {
  it.each(TABLES)("%s: a query with no WHERE shows only your own rows", async (table) => {
    const companies = await asCompany(ali.orgId, async (db) => (await db.query(`SELECT DISTINCT org_id FROM ${table}`)).rows);
    expect(companies).toEqual([{ org_id: ali.orgId }]);
  });

  it.each(TABLES)("%s: with no company set, there are no rows", async (table) => {
    const { rows } = await withDb(env.HYPERDRIVE.connectionString, (db) => db.query(`SELECT * FROM ${table}`));
    expect(rows).toEqual([]);
  });

  // $1 is Zara's company. Each row is a valid one, so only the policy can refuse it.
  it.each([
    ["customers", "(org_id, name, email, city) VALUES ($1, 'Planted', 'planted@example.com', 'Lahore')"],
    ["categories", "(org_id, name) VALUES ($1, 'Planted')"],
    ["products", "(org_id, category_id, name, price) VALUES ($1, 1, 'Planted', 1)"],
    ["orders", "(org_id, customer_id, order_date) VALUES ($1, 1, '2026-12-26')"],
    ["company_settings", "(org_id) VALUES ($1)"],
    ["company_playbook", "(org_id) VALUES ($1)"],
    ["order_items", "(org_id, order_id, product_id, quantity, unit_price) VALUES ($1, 1055, 1, 1, 1)"],
    ["policy_documents", "(org_id, document_id, title) VALUES ($1, 'planted', 'Planted')"],
    ["policy_passages", "(org_id, document_id, line, content, embedding, embedding_model) VALUES ($1, 'returns', 2, 'Planted', array_fill(1, ARRAY[1024])::vector, 'test')"],
  ])("%s: you can't add a row to another company", async (table, row) => {
    await expect(asCompany(ali.orgId, (db) => db.query(`INSERT INTO ${table} ${row}`, [zara.orgId]))).rejects.toThrow(
      `new row violates row-level security policy for table "${table}"`,
    );
  });

  it.each(["customers", "categories", "products", "orders", "order_items", "policy_documents", "policy_passages"])(
    "%s: changing or deleting another company's rows touches none",
    async (table) => {
      const touched = await asCompany(ali.orgId, async (db) => [
        (await db.query(`UPDATE ${table} SET org_id = org_id WHERE org_id = $1`, [zara.orgId])).rowCount,
        (await db.query(`DELETE FROM ${table} WHERE org_id = $1`, [zara.orgId])).rowCount,
      ]);
      expect(touched).toEqual([0, 0]);
    },
  );

  it("one shared connection, company after company, never remembers the last one", async () => {
    await withDb(env.HYPERDRIVE.connectionString, async (db) => {
      for (let turn = 0; turn < 10; turn++) {
        const { orgId } = turn % 2 ? zara : ali;
        const seen = await companyTransaction(db, orgId, () => db.query("SELECT DISTINCT org_id FROM orders"));
        expect(seen.rows).toEqual([{ org_id: orgId }]);
        expect((await db.query("SELECT 1 FROM orders")).rows).toEqual([]); // between two transactions
      }
    });
  }, MANY_CALLS);
});

describe("the rules around the rows (lesson 19.10)", () => {
  const asOwner = async (sql: string) => (await withDb(env.TEST_OWNER_URL, (db) => db.query(sql))).rows;
  const OURS = "n.nspname NOT IN ('pg_catalog', 'information_schema') AND n.nspname NOT LIKE 'pg_t%'";

  it("forces the same policy on every table that has a company, for reading and writing", async () => {
    // Asks Postgres for the tables, so a new table without a lock fails here too.
    const tables = await asOwner(
      `SELECT n.nspname || '.' || c.relname AS name, c.relrowsecurity AS enabled, c.relforcerowsecurity AS forced,
              (SELECT json_agg(json_build_array(p.polcmd, p.polroles::text, pg_get_expr(p.polqual, c.oid), pg_get_expr(p.polwithcheck, c.oid)))
                 FROM pg_policy AS p WHERE p.polrelid = c.oid) AS policies
         FROM pg_class AS c
         JOIN pg_namespace AS n ON n.oid = c.relnamespace
         JOIN pg_attribute AS a ON a.attrelid = c.oid AND a.attname = 'org_id' AND NOT a.attisdropped
        WHERE c.relkind IN ('r', 'p') AND ${OURS}`,
    );
    expect(tables).toHaveLength(15);
    const rule = "(org_id = current_setting('app.tenant_id'::text, true))";
    for (const { name, ...lock } of tables) {
      // '*' is every command, {0} is every role.
      expect(lock, name).toEqual({ enabled: true, forced: true, policies: [["*", "{0}", rule, rule]] });
    }
  });

  it("has the company in every primary key and unique rule", async () => {
    const without = await asOwner(
      `SELECT r.conname FROM pg_constraint AS r JOIN pg_namespace AS n ON n.oid = r.connamespace
        WHERE ${OURS} AND r.contype IN ('p', 'u') AND r.conrelid::regclass::text <> 'schema_migrations'
          AND NOT EXISTS (SELECT 1 FROM pg_attribute AS a
                           WHERE a.attrelid = r.conrelid AND a.attnum = ANY (r.conkey) AND a.attname = 'org_id')`,
    );
    expect(without).toEqual([]);
  });

  it("gives the connector no function or view that skips the policies", async () => {
    const functions = await asOwner(
      `SELECT p.oid::regprocedure::text AS name FROM pg_proc AS p JOIN pg_namespace AS n ON n.oid = p.pronamespace
        WHERE ${OURS} AND p.prosecdef
          AND has_schema_privilege('sales_connector', n.oid, 'USAGE') AND has_function_privilege('sales_connector', p.oid, 'EXECUTE')`,
    );
    // An ordinary view is safe only with security_invoker. A materialized view is a
    // saved copy of the rows and can't have policies at all.
    const views = await asOwner(
      `SELECT c.oid::regclass::text AS name FROM pg_class AS c JOIN pg_namespace AS n ON n.oid = c.relnamespace
        WHERE ${OURS}
          AND (c.relkind = 'm' OR (c.relkind = 'v' AND NOT COALESCE(c.reloptions::text ~ 'security_invoker=(true|on|1)', false)))
          AND has_schema_privilege('sales_connector', n.oid, 'USAGE') AND has_table_privilege('sales_connector', c.oid, 'SELECT')`,
    );
    expect({ functions, views }).toEqual({ functions: [], views: [] });
  });

  it("lets neither role TRUNCATE a table", async () => {
    const allowed = await asOwner(
      `SELECT c.oid::regclass::text AS name, role
         FROM pg_class AS c JOIN pg_namespace AS n ON n.oid = c.relnamespace
        CROSS JOIN unnest(ARRAY['sales_connector', current_user]) AS role
        WHERE c.relkind IN ('r', 'p') AND n.nspname IN ('public', 'staging') AND has_table_privilege(role, c.oid, 'TRUNCATE')`,
    );
    expect(allowed).toEqual([]);
  });
});

describe("every tool", () => {
  it("is in this matrix, so a new tool can't be forgotten", async () => {
    const { tools } = (await mcp("tools/list", {}, undefined, ali.token)).result;
    const names = tools.map((tool: { name: string }) => tool.name).sort();
    expect(names).toEqual([...Object.keys(READS), ...WRITES].sort());
  });

  it("gives Ali the same answers after Zara's company adds its data", async () => {
    const now = await readEverything(ali);
    expect(JSON.stringify(now)).not.toContain(MARK);
    expect(now).toEqual(aliAlone);
  }, MANY_CALLS);

  it("gives Zara only Zara's customers", async () => {
    const { orders } = (await callTool("list_orders", { limit: 50 }, zara.token)).structuredContent;
    expect(orders).toHaveLength(50);
    expect(orders.every((order: { customer: string }) => order.customer.startsWith(MARK))).toBe(true);
  });

  it("answers the same whether a name is Zara's or nobody's", async () => {
    const ask = async (customer: string, product: string) => {
      const result = await callTool("create_order", { customer, items: [{ product, quantity: 1 }] }, ali.token);
      expect(result.isError).toBe(true);
      return result.content[0].text.replace(customer, "NAME").replace(product, "NAME");
    };
    expect(await ask(`${MARK} Rabia Cafe`, "Honey 500g")).toBe(await ask("Nobody", "Honey 500g"));
    expect(await ask("Rabia Cafe", `${MARK} Honey 500g`)).toBe(await ask("Rabia Cafe", "Nothing"));
  }, MANY_CALLS);

  it("keeps calls from both companies apart when they arrive together", async () => {
    const calls = Array.from({ length: 10 }, (_, n) => (n % 2 ? zara : ali));
    const answers = await Promise.all(calls.map((user) => callTool("list_orders", { limit: 5 }, user.token)));
    answers.forEach((answer, n) => {
      const { orders } = answer.structuredContent;
      expect(orders).toHaveLength(5);
      for (const order of orders) expect(order.customer.startsWith(MARK)).toBe(calls[n] === zara);
    });
  }, MANY_CALLS);
});
