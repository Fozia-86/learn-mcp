// Step 05 instruction 5: each normal form keeps every sale and removes a fault.
import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { withDb } from "../src/db";

const query = (sql: string) => withDb(env.TEST_OWNER_URL, async (db) => (await db.query(sql)).rows);

describe("first normal form", () => {
  it("gives each product its own row: 172 single rows + 4 rows split in two = 180", async () => {
    const rows = await query(
      `SELECT COUNT(*)::int AS lines, COUNT(DISTINCT order_id)::int AS orders,
              COUNT(*) FILTER (WHERE product_name LIKE '%,%')::int AS mixed_cells
         FROM staging.sales_1nf`,
    );
    expect(rows).toEqual([{ lines: 180, orders: 110, mixed_cells: 0 }]);
  });

  it("keeps each product with its own price and quantity", async () => {
    const rows = await query(
      "SELECT product_name, category, price, quantity FROM staging.sales_1nf WHERE order_id = 1012 ORDER BY product_name",
    );
    expect(rows).toEqual([
      { product_name: "Black Tea 500g", category: "Drinks", price: 850, quantity: 4 },
      { product_name: "Potato Chips", category: "Snacks", price: 100, quantity: 5 },
    ]);
  });
});

describe("second normal form", () => {
  it("splits the sheet into orders, products and order lines", async () => {
    const rows = await query(
      `SELECT (SELECT COUNT(*) FROM staging.orders_2nf)::int      AS orders,
              (SELECT COUNT(*) FROM staging.products_2nf)::int    AS products,
              (SELECT COUNT(*) FROM staging.order_items_2nf)::int AS lines`,
    );
    expect(rows).toEqual([{ orders: 110, products: 13, lines: 180 }]);
  });

  it("keeps today's price on the product and the old price on old sales", async () => {
    const today = await query("SELECT price FROM staging.products_2nf WHERE product_name = 'Black Tea 500g'");
    const sold = await query(
      "SELECT DISTINCT unit_price FROM staging.order_items_2nf WHERE product_name = 'Black Tea 500g' ORDER BY unit_price",
    );
    expect(today).toEqual([{ price: 950 }]);
    expect(sold).toEqual([{ unit_price: 850 }, { unit_price: 950 }]);
  });
});

describe("third normal form", () => {
  it("has the five tables, with nothing lost", async () => {
    const rows = await query(
      `SELECT (SELECT COUNT(*) FROM customers WHERE org_id = 'org_demo')::int   AS customers,
              (SELECT COUNT(*) FROM categories WHERE org_id = 'org_demo')::int  AS categories,
              (SELECT COUNT(*) FROM products WHERE org_id = 'org_demo')::int    AS products,
              (SELECT COUNT(*) FROM orders WHERE org_id = 'org_demo')::int      AS orders,
              (SELECT COUNT(*) FROM order_items WHERE org_id = 'org_demo')::int AS lines`,
    );
    expect(rows).toEqual([{ customers: 10, categories: 4, products: 13, orders: 110, lines: 180 }]);
  });

  it("adds up to the same money as the 1NF sheet", async () => {
    const [sums] = await query(
      `SELECT (SELECT SUM(quantity * unit_price) FROM order_items WHERE org_id = 'org_demo')::int AS normalized,
              (SELECT SUM(quantity * price) FROM staging.sales_1nf)::int  AS sheet`,
    );
    expect(sums.normalized).toBe(sums.sheet);
  });

  it("stores each customer's city once", async () => {
    const rows = await query("SELECT city FROM customers WHERE org_id = 'org_demo' AND name = 'Ahmed Traders'");
    expect(rows).toEqual([{ city: "Multan" }]);
  });

  it("refuses an order for a customer that doesn't exist, or that belongs to another company", async () => {
    await expect(
      query("INSERT INTO orders (org_id, customer_id, order_date) VALUES ('org_demo', 999, '2026-12-24')"),
    ).rejects.toThrow("violates foreign key constraint");
    await expect(
      query("INSERT INTO orders (org_id, customer_id, order_date) VALUES ('org_other', 1, '2026-12-24')"),
    ).rejects.toThrow("violates foreign key constraint");
  });

  it("refuses a quantity of zero and a second customer with the same email", async () => {
    await expect(
      query("INSERT INTO order_items VALUES ('org_demo', 1001, 1, 0, 100)"),
    ).rejects.toThrow("violates check constraint");
    await expect(
      query("INSERT INTO customers (org_id, name, email, city) VALUES ('org_demo', 'Copy', 'sara@example.com', 'Lahore')"),
    ).rejects.toThrow("violates unique constraint");
  });
});
