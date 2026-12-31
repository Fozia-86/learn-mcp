// Step 05 instruction 4: the messy sheet is loaded, with the faults we study.
import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { withDb } from "../src/db";

const query = (sql: string) => withDb(env.TEST_OWNER_URL, async (db) => (await db.query(sql)).rows);

describe("staging.flat_sales", () => {
  it("has a year of order lines", async () => {
    const rows = await query(
      "SELECT COUNT(*)::int AS lines, COUNT(DISTINCT order_id)::int AS orders FROM staging.flat_sales WHERE org_id = 'org_demo'",
    );
    expect(rows).toEqual([{ lines: 176, orders: 110 }]);
  });

  it("update anomaly: one customer has two cities", async () => {
    const rows = await query(
      `SELECT customer_name, COUNT(DISTINCT customer_city)::int AS cities FROM staging.flat_sales
        WHERE org_id = 'org_demo' GROUP BY customer_name HAVING COUNT(DISTINCT customer_city) > 1`,
    );
    expect(rows).toEqual([{ customer_name: "Ahmed Traders", cities: 2 }]);
  });

  it("insert anomaly: a product with no order is refused", async () => {
    await expect(
      query(
        `INSERT INTO staging.flat_sales (org_id, product_name, category, price, quantity)
         VALUES ('org_demo', 'Orange Juice 1L', 'Drinks', '350', '0')`,
      ),
    ).rejects.toThrow('null value in column "order_id"');
  });

  it("delete anomaly: one order holds all we know about a customer and a product", async () => {
    const rows = await query(
      "SELECT order_id FROM staging.flat_sales WHERE org_id = 'org_demo' AND (customer_name = 'Rabia Cafe' OR product_name = 'Honey 500g')",
    );
    expect(rows).toEqual([{ order_id: 1055 }]);
  });

  it("breaks 1NF: four rows hold several products in one cell", async () => {
    const rows = await query("SELECT order_id FROM staging.flat_sales WHERE org_id = 'org_demo' AND product_name LIKE '%,%' ORDER BY order_id");
    expect(rows.map((row) => row.order_id)).toEqual([1012, 1037, 1068, 1094]);
  });
});
