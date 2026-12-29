// Shared by data-matrix.test.ts and query-check.test.ts: two companies that use the
// SAME customer, product and order numbers, and one example call for every tool.
import { env } from "cloudflare:workers";
import type { Client } from "pg";
import { expect } from "vitest";
import { seedCompany } from "../db/seed-company";
import { withDb } from "../src/db";
import { callTool } from "./helpers";
import { signUpAndConnect } from "./oauth";

export type User = Awaited<ReturnType<typeof signUpAndConnect>>;

// Every name of the second company starts with this, so one leaked row is easy to see.
export const MARK = "ZARA-ONLY";

// Every tool that writes. Each is tried across companies in its own test.
export const WRITES = ["create_order", "invite_member", "remove_member", "update_company_settings"];

// A returns policy with one rule. Its embedding is 1,024 ones: enough to test who can
// see the row. What a search finds is tested with the test embedder.
export async function addPolicy(db: Client, orgId: string, rule: string): Promise<void> {
  await db.query("INSERT INTO policy_documents (org_id, document_id, title) VALUES ($1, 'returns', 'Returns policy')", [orgId]);
  await db.query(
    `INSERT INTO policy_passages (org_id, document_id, line, content, embedding, embedding_model)
     VALUES ($1, 'returns', 1, $2, array_fill(1, ARRAY[1024])::vector, 'test')`,
    [orgId, rule],
  );
}

// mark and url: test/tenancy/ also marks the first company, and puts one company in the
// dedicated database.
export async function addSecondCompany(orgId: string, mark = MARK, url = env.TEST_OWNER_URL): Promise<void> {
  await withDb(url, async (db) => {
    await seedCompany(db, orgId);
    await db.query(`UPDATE customers  SET name = '${mark} ' || name, city = '${mark}' WHERE org_id = $1`, [orgId]);
    await db.query(`UPDATE categories SET name = '${mark} ' || name WHERE org_id = $1`, [orgId]);
    await db.query(`UPDATE products   SET name = '${mark} ' || name, description = '${mark} ' || description WHERE org_id = $1`, [orgId]);
    await addPolicy(db, orgId, `${mark} Opened items can be returned within 30 days.`);
    await db.query("INSERT INTO company_settings VALUES ($1, 'USD', 3, 999)", [orgId]);
    await db.query(`UPDATE staging.flat_sales SET customer_name = '${mark} ' || customer_name, customer_city = '${mark}' WHERE org_id = $1`, [orgId]);
  });
}

// Every tool that reads, with calls that together run every query it has.
export const READS: Record<string, Record<string, unknown>[]> = {
  list_orders: [{ limit: 50 }, { orderId: 1055 }, { customer: "a", product: "e", limit: 50 }],
  get_sales_summary: ["month", "product", "customer"].map((groupBy) => ({ groupBy, limit: 50 })),
  answer_business_question: [
    "monthly_revenue", "top_products", "slow_products", "best_customers", "quiet_customers",
    "revenue_by_category", "revenue_by_city", "biggest_orders", "average_order_value", "price_changes",
  ].map((question) => ({ question, limit: 50 })),
  describe_schema: [{}],
  compare_designs: [
    "revenue_by_city", "best_customers", "top_products", "revenue_by_category", "monthly_revenue",
  ].map((question) => ({ question })),
  list_company_members: [{}],
  list_my_companies: [{}],
  get_company_settings: [{}],
};

// Run every reading call as one user. A tool that fails or finds nothing stops the
// test here: an empty answer leaks nothing, but it is still a bug.
export async function readEverything(user: User): Promise<Record<string, unknown>> {
  const answers: Record<string, unknown> = {};
  for (const [tool, calls] of Object.entries(READS)) {
    for (const args of calls) {
      const call = `${tool} ${JSON.stringify(args)}`;
      const result = await callTool(tool, args, user.token);
      expect(result.isError, `${call} gave no answer: ${result.content?.[0]?.text}`).toBeFalsy();
      const found = result.structuredContent;
      const rows = found.orders ?? found.rows ?? found.tables ?? found.members ?? found.companies ?? found.differences ?? (found.settings ? [found.settings] : []);
      expect(rows.length + (found.sameLabels ?? 0), `${call} found nothing`).toBeGreaterThan(0);
      for (const table of found.tables ?? []) expect(table.rows, `${call} counts no rows in ${table.name}`).toBeGreaterThan(0);
      answers[call] = found;
    }
  }
  return answers;
}
