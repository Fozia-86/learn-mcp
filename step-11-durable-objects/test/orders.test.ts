// Step 06 instruction 4: the list and summary tools, called the way Claude calls
// them. Ali's company has a copy of the demo sales, Sara's has one order.
import { env } from "cloudflare:workers";
import { beforeAll, describe, expect, it } from "vitest";
import { seedCompany } from "../db/seed-company";
import { withDb } from "../src/db";
import { callTool } from "./helpers";
import { signUpAndConnect } from "./oauth";

type User = Awaited<ReturnType<typeof signUpAndConnect>>;
type Order = { order_id: number; order_date: string; customer: string; total: number };
let ali: User;
let sara: User;
const MANY_CALLS = 180_000; // these make many calls to a Neon that is far away

beforeAll(async () => {
  ali = await signUpAndConnect("Ali");
  sara = await signUpAndConnect("Sara");
  await withDb(env.TEST_OWNER_URL, async (db) => {
    await seedCompany(db, ali.orgId);
    await db.query("INSERT INTO customers VALUES ($1, 1, 'Sara Only Shop', 'only@example.com', 'Quetta')", [sara.orgId]);
    await db.query("INSERT INTO categories VALUES ($1, 1, 'Toys')", [sara.orgId]);
    await db.query("INSERT INTO products VALUES ($1, 1, 1, 'Kite', 100)", [sara.orgId]);
    await db.query("INSERT INTO orders VALUES ($1, 1, 1, '2026-05-01')", [sara.orgId]);
    await db.query("INSERT INTO order_items VALUES ($1, 1, 1, 3, 90)", [sara.orgId]);
  });
}, MANY_CALLS);

const list = (args: Record<string, unknown> = {}, who = ali) => callTool("list_orders", args, who.token);
const summary = (args: Record<string, unknown>, who = ali) => callTool("get_sales_summary", args, who.token);

// Follow nextCursor until the last page.
async function everyPage(args: Record<string, unknown>): Promise<Order[][]> {
  const pages: Order[][] = [];
  let cursor: string | null = null;
  do {
    const { orders, nextCursor }: { orders: Order[]; nextCursor: string | null } = (
      await list({ ...args, ...(cursor ? { cursor } : {}) })
    ).structuredContent;
    pages.push(orders);
    cursor = nextCursor;
  } while (cursor && pages.length < 20);
  return pages;
}

describe("list_orders", () => {
  it("pages through every order exactly once, newest first", async () => {
    const pages = await everyPage({ limit: 25 });
    expect(pages.map((page) => page.length)).toEqual([25, 25, 25, 25, 10]);
    const orders = pages.flat();
    expect(new Set(orders.map((o) => o.order_id)).size).toBe(110);
    expect(orders.reduce((sum, o) => sum + o.total, 0)).toBe(647290);
    const inOrder = [...orders].sort((a, b) => b.order_date.localeCompare(a.order_date) || b.order_id - a.order_id);
    expect(orders).toEqual(inOrder);
  }, MANY_CALLS);

  it("doesn't repeat or miss an order when a new one arrives between two pages", async () => {
    const first = (await list({ limit: 5 })).structuredContent;
    await withDb(env.TEST_OWNER_URL, async (db) => {
      await db.query("INSERT INTO orders VALUES ($1, 9001, 1, '2026-12-31')", [ali.orgId]);
      await db.query("INSERT INTO order_items VALUES ($1, 9001, 1, 1, 10)", [ali.orgId]);
    });
    try {
      const second = (await list({ limit: 5, cursor: first.nextCursor })).structuredContent;
      const both = [...first.orders, ...second.orders].map((o: Order) => o.order_id);
      const expected = (await list({ limit: 11 })).structuredContent.orders.map((o: Order) => o.order_id);
      expect(expected[0]).toBe(9001);
      expect(both).toEqual(expected.slice(1));
    } finally {
      await withDb(env.TEST_OWNER_URL, async (db) => {
        await db.query("DELETE FROM order_items WHERE org_id = $1 AND order_id = 9001", [ali.orgId]);
        await db.query("DELETE FROM orders WHERE org_id = $1 AND order_id = 9001", [ali.orgId]);
      });
    }
  }, MANY_CALLS);

  it("filters by customer, product and dates, and together", async () => {
    const rabia = (await list({ customer: "rabia" })).structuredContent;
    expect(rabia.orders.map((o: Order) => o.order_id)).toEqual([1055]);
    const honey = (await list({ product: "honey 500G", customer: "Rabia" })).structuredContent;
    expect(honey.orders).toEqual(rabia.orders);
    const july = (await list({ from: "2026-07-01", to: "2026-07-31", limit: 50 })).structuredContent.orders;
    expect(july.length).toBeGreaterThan(0);
    expect(july.every((o: Order) => o.order_date.startsWith("2026-07"))).toBe(true);
  }, MANY_CALLS);

  it("treats % and quotes in a filter as plain text", async () => {
    for (const customer of ["%", "' OR 'a'='a"]) {
      const result = await list({ customer });
      expect(result.isError).toBeFalsy();
      expect(result.structuredContent).toEqual({ currency: "PKR", orders: [], nextCursor: null });
    }
  });

  it("explains a broken cursor, and refuses bad input", async () => {
    const broken = await list({ cursor: "page-2" });
    expect(broken.isError).toBe(true);
    expect(broken.content[0].text).toContain("nextCursor");
    for (const bad of [{ limit: 51 }, { limit: 0 }, { from: "July" }, { from: "2026-08-01", to: "2026-07-01" }]) {
      expect((await list(bad)).isError, JSON.stringify(bad)).toBe(true);
    }
  });

  it("shows only the caller's company, even with another company's cursor", async () => {
    const { nextCursor } = (await list({ limit: 5 })).structuredContent;
    const { orders } = (await list({ cursor: nextCursor }, sara)).structuredContent;
    expect(orders.map((o: Order) => o.customer)).toEqual(["Sara Only Shop"]);
  });

  it("keeps the biggest page small", async () => {
    const text = (await list({ limit: 50 })).content[0].text;
    expect(text.length).toBeLessThan(6_000); // about 2,000 tokens
  });
});

describe("get_sales_summary", () => {
  it("gives the same total whichever way it groups", async () => {
    for (const groupBy of ["month", "product", "customer"]) {
      const result = (await summary({ groupBy, limit: 50 })).structuredContent;
      expect(result.totalRevenue, groupBy).toBe(647290);
      expect(result.totalOrders, groupBy).toBe(110);
      expect(result.moreRows, groupBy).toBe(false);
      expect(result.rows.reduce((sum: number, row: { revenue: number }) => sum + row.revenue, 0), groupBy).toBe(647290);
    }
  }, MANY_CALLS);

  it("keeps the whole period's total when it cuts the rows", async () => {
    const result = (await summary({ groupBy: "customer", limit: 3 })).structuredContent;
    expect(result.rows).toHaveLength(3);
    expect(result.moreRows).toBe(true);
    expect(result.totalRevenue).toBe(647290);
  });

  it("counts only the caller's company, and handles an empty period", async () => {
    expect((await summary({ groupBy: "product" }, sara)).structuredContent).toMatchObject({
      totalRevenue: 270,
      rows: [{ product: "Kite", revenue: 270, units: 3 }],
    });
    const empty = await summary({ groupBy: "month", from: "2020-01-01", to: "2020-12-31" });
    expect(empty.isError).toBeFalsy();
    expect(empty.structuredContent).toMatchObject({ totalRevenue: 0, totalOrders: 0, rows: [] });
  });
});
