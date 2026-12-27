// Step 06 instruction 5: create_order writes the whole order or nothing.
import { env } from "cloudflare:workers";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { seedCompany } from "../db/seed-company";
import { withDb } from "../src/db";
import { callTool } from "./helpers";
import { signUpAndConnect } from "./oauth";

type User = Awaited<ReturnType<typeof signUpAndConnect>>;
let ali: User;
let sara: User;
const MANY_CALLS = 60_000;

beforeAll(async () => {
  ali = await signUpAndConnect("Ali");
  sara = await signUpAndConnect("Sara");
  await withDb(env.TEST_OWNER_URL, (db) => seedCompany(db, ali.orgId));
}, MANY_CALLS);

const create = (args: Record<string, unknown>, who = ali) => callTool("create_order", args, who.token);
const asOwner = (sql: string, values: unknown[]) => withDb(env.TEST_OWNER_URL, async (db) => (await db.query(sql, values)).rows);
// How many order headers and lines the company has.
const counts = async () =>
  (
    await asOwner(
      `SELECT (SELECT COUNT(*)::int FROM orders WHERE org_id = $1) AS orders,
              (SELECT COUNT(*)::int FROM order_items WHERE org_id = $1) AS lines`,
      [ali.orgId],
    )
  )[0];

describe("create_order", () => {
  it("saves the header and its lines at today's prices", async () => {
    const before = await counts();
    const result = await create({
      customer: "rabia cafe",
      items: [{ product: "Honey 500g", quantity: 2 }, { product: "black tea 500g", quantity: 1 }],
    });
    expect(result.isError).toBeFalsy();
    const order = result.structuredContent;
    expect(order.customer).toBe("Rabia Cafe");
    expect(await counts()).toEqual({ orders: before.orders + 1, lines: before.lines + 2 });
    // Every saved price is the product's own price, not one from the call.
    const saved = await asOwner(
      `SELECT p.name AS product, i.quantity, i.unit_price, p.price
         FROM order_items AS i JOIN products AS p ON p.org_id = i.org_id AND p.product_id = i.product_id
        WHERE i.org_id = $1 AND i.order_id = $2`,
      [ali.orgId, order.order_id],
    );
    expect(saved).toHaveLength(2);
    expect(saved.every((row) => row.unit_price === row.price)).toBe(true);
    expect(order.total).toBe(saved.reduce((sum, row) => sum + row.quantity * row.price, 0));
    // The newest order in the list is the one we just made.
    const { orders } = (await callTool("list_orders", { limit: 1 }, ali.token)).structuredContent;
    expect(orders[0]).toMatchObject({ order_id: order.order_id, total: order.total });
  }, MANY_CALLS);

  it("keeps an old order's price when the product's price changes", async () => {
    const { order_id, total } = (await create({ customer: "Rabia Cafe", items: [{ product: "Honey 500g", quantity: 1 }] })).structuredContent;
    await asOwner("UPDATE products SET price = price + 500 WHERE org_id = $1 AND name = 'Honey 500g'", [ali.orgId]);
    const [line] = await asOwner("SELECT unit_price FROM order_items WHERE org_id = $1 AND order_id = $2", [ali.orgId, order_id]);
    expect(line.unit_price).toBe(total);
  });

  it("saves nothing when the second product doesn't exist, and says what does", async () => {
    const before = await counts();
    const result = await create({
      customer: "Rabia Cafe",
      items: [{ product: "Honey 500g", quantity: 1 }, { product: "Gold Bar", quantity: 1 }],
    });
    expect(result.isError).toBe(true);
    expect(result.content[0].text).toContain('No product is called "Gold Bar"');
    expect(result.content[0].text).toContain("Honey 500g");
    expect(await counts()).toEqual(before);
  });

  it.each([
    ["no items", { items: [] }],
    ["zero", { items: [{ product: "Honey 500g", quantity: 0 }] }],
    ["a negative quantity", { items: [{ product: "Honey 500g", quantity: -5 }] }],
    ["half a jar", { items: [{ product: "Honey 500g", quantity: 1.5 }] }],
    ["the same product twice", { items: [{ product: "Honey 500g", quantity: 1 }, { product: "honey 500g", quantity: 2 }] }],
    ["an unknown customer", { customer: "Nobody", items: [{ product: "Honey 500g", quantity: 1 }] }],
  ])("refuses %s and saves nothing", async (_what, args) => {
    const before = await counts();
    expect((await create({ customer: "Rabia Cafe", ...args })).isError).toBe(true);
    expect(await counts()).toEqual(before);
  });

  it("can't use another company's customers or products", async () => {
    const result = await create({ customer: "Rabia Cafe", items: [{ product: "Honey 500g", quantity: 1 }] }, sara);
    expect(result.isError).toBe(true);
    // The same words as for a customer that nobody has.
    expect(result.content[0].text).toContain('No customer is called "Rabia Cafe"');
  });

  it("asks to check first when the database doesn't confirm", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const original = env.HYPERDRIVE;
    try {
      (env as { HYPERDRIVE: unknown }).HYPERDRIVE = { connectionString: "postgres://nobody:hidden-password@127.0.0.1:1/none" };
      const result = await create({ customer: "Rabia Cafe", items: [{ product: "Honey 500g", quantity: 1 }] });
      expect(result.isError).toBe(true);
      expect(result.content[0].text).toContain("use list_orders to check");
      expect(JSON.stringify([result, log.mock.calls])).not.toContain("hidden-password");
    } finally {
      (env as { HYPERDRIVE: unknown }).HYPERDRIVE = original;
      log.mockRestore();
    }
  });
});
