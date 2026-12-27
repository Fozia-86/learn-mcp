// Step 05 instruction 6: the read-only sales tools, called the way Claude calls
// them, against a real Postgres.
import { env } from "cloudflare:workers";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { seedCompany } from "../db/seed-company";
import { withDb } from "../src/db";
import { QUESTIONS } from "../src/sales";
import { callTool, mcp } from "./helpers";
import { signUpAndConnect, type SignedIn } from "./oauth";

let ali: SignedIn; // his company has the demo sales
let sara: SignedIn; // her company has one sale of its own
let hina: SignedIn; // her company has none

// Every call opens its own connection to Neon, which can take a second from far
// away. These tests make many calls, so they get more time than the usual 15 s
// and run a few calls side by side. No check is skipped.
const MANY_CALLS = 60_000;
async function eachOf<T>(items: readonly T[], work: (item: T) => Promise<void>) {
  for (let i = 0; i < items.length; i += 3) await Promise.all(items.slice(i, i + 3).map(work));
}

beforeAll(async () => {
  ali = await signUpAndConnect("Ali");
  sara = await signUpAndConnect("Sara");
  hina = await signUpAndConnect("Hina");
  await withDb(env.TEST_OWNER_URL, async (db) => {
    await seedCompany(db, ali.orgId);
    await db.query("INSERT INTO customers VALUES ($1, 1, 'Sara Only Shop', 'only@example.com', 'Quetta')", [sara.orgId]);
    await db.query("INSERT INTO categories VALUES ($1, 1, 'Toys')", [sara.orgId]);
    await db.query("INSERT INTO products VALUES ($1, 1, 1, 'Kite', 100), ($1, 2, 1, 'Ball', 50)", [sara.orgId]);
    await db.query("INSERT INTO orders VALUES ($1, 1, 1, '2026-05-01')", [sara.orgId]);
    await db.query("INSERT INTO order_items VALUES ($1, 1, 1, 3, 90)", [sara.orgId]);
  });
}, MANY_CALLS);

const ask = (args: Record<string, unknown>, who = ali) => callTool("answer_business_question", args, who.token);

describe("the tool list", () => {
  it("marks every tool that only reads, and none takes SQL or a company", async () => {
    const { tools } = (await mcp("tools/list", {}, undefined, ali.token)).result;
    expect(tools.map((t: { name: string }) => t.name).sort()).toEqual([
      "answer_business_question",
      "compare_designs",
      "create_order",
      "describe_schema",
      "get_sales_summary",
      "list_company_members",
      "list_orders",
    ]);
    for (const tool of tools) {
      expect(tool.annotations.readOnlyHint, tool.name).toBe(tool.name !== "create_order");
      expect(Object.keys(tool.inputSchema.properties ?? {})).not.toEqual(expect.arrayContaining(["sql"]));
      expect(JSON.stringify(Object.keys(tool.inputSchema.properties ?? {}))).not.toMatch(/sql|query|org|company|user/i);
    }
  });
});

describe("answer_business_question", () => {
  it("has ten questions, and every one runs", async () => {
    const names = Object.keys(QUESTIONS);
    expect(names).toHaveLength(10);
    await eachOf(names, async (question) => {
      const result = await ask({ question });
      expect(result.isError, question).toBeFalsy();
      expect(result.structuredContent.rows.length, question).toBeGreaterThan(0);
    });
  }, MANY_CALLS);

  it("monthly revenue adds up to the year's total", async () => {
    const { rows } = (await ask({ question: "monthly_revenue" })).structuredContent;
    expect(rows).toHaveLength(12);
    expect(rows[0].month).toBe("2026-01");
    expect(rows.reduce((sum: number, row: { revenue: number }) => sum + row.revenue, 0)).toBe(647290);
  });

  it("keeps to the period, and says when there are more rows", async () => {
    const quarter = (await ask({ question: "monthly_revenue", from: "2026-07-01", to: "2026-09-30" })).structuredContent;
    expect(quarter.rows.map((r: { month: string }) => r.month)).toEqual(["2026-07", "2026-08", "2026-09"]);
    expect(quarter.moreRows).toBe(false);
    const two = (await ask({ question: "top_products", limit: 2 })).structuredContent;
    expect(two.rows).toHaveLength(2);
    expect(two.moreRows).toBe(true);
  });

  it("finds the tea's price change", async () => {
    const { rows } = (await ask({ question: "price_changes" })).structuredContent;
    expect(rows).toContainEqual({ product: "Black Tea 500g", lowest_price: 850, highest_price: 950, price_today: 950 });
  });

  it("lists a product that was never sold", async () => {
    const { rows } = (await ask({ question: "slow_products" }, sara)).structuredContent;
    expect(rows).toEqual([{ product: "Ball", units: 0 }, { product: "Kite", units: 3 }]);
  });

  it("refuses SQL, an unknown question, a bad date and a period that runs backwards", async () => {
    for (const args of [
      { question: "SELECT * FROM customers" },
      { question: "monthly_revenue", from: "2026-01-01'; DROP TABLE orders; --" },
      { question: "monthly_revenue", from: "2026-09-01", to: "2026-07-01" },
    ]) {
      const result = await ask(args);
      expect(Boolean(result.isError || result.error), JSON.stringify(args)).toBe(true);
    }
  });
});

describe("one company never sees another's sales", () => {
  it("answers every question from the caller's own rows only", async () => {
    await eachOf(Object.keys(QUESTIONS), async (question) => {
      const forAli = JSON.stringify(await ask({ question, limit: 50 }, ali));
      const forSara = JSON.stringify(await ask({ question, limit: 50 }, sara));
      expect(forAli).not.toMatch(/Sara Only Shop|Quetta|Kite|Toys/);
      expect(forSara).not.toMatch(/Ahmed|Karachi|Tea|Drinks/);
    });
    const total = await ask({ question: "average_order_value" }, sara);
    expect(total.structuredContent.rows).toEqual([{ orders: 1, revenue: 270, average_order: 270 }]);
  }, MANY_CALLS);

  it("tells an empty company that it has no sales, instead of showing zeros", async () => {
    const result = await ask({ question: "monthly_revenue" }, hina);
    expect(result.isError).toBe(true);
    expect(result.content[0].text).toContain("no sales data");
  });
});

describe("describe_schema", () => {
  it("shows columns, keys and the caller's own row counts", async () => {
    const { tables } = (await callTool("describe_schema", {}, ali.token)).structuredContent;
    const orders = tables.find((t: { name: string }) => t.name === "orders");
    expect(orders.rows).toBe(110);
    expect(orders.columns.map((c: { name: string }) => c.name)).toEqual(["org_id", "order_id", "customer_id", "order_date"]);
    expect(orders.keys).toEqual([
      "PRIMARY KEY (org_id, order_id)",
      "FOREIGN KEY (org_id, customer_id) REFERENCES customers(org_id, customer_id)",
    ]);
    const sheet = tables.find((t: { name: string }) => t.name === "staging.flat_sales");
    expect(sheet).toMatchObject({ rows: 176, keys: [] });
  });
});

describe("compare_designs", () => {
  it("shows Ahmed Traders in two cities in the sheet, and in one in the tables", async () => {
    const result = (await callTool("compare_designs", { question: "revenue_by_city" }, ali.token)).structuredContent;
    expect(result.differences.map((d: { label: string }) => d.label)).toEqual(expect.arrayContaining(["Karachi", "Multan"]));
    const update = result.anomalies.filter((a: { kind: string }) => a.kind === "update");
    expect(update).toHaveLength(1);
    expect(update[0].detail).toContain("Ahmed Traders has two cities in the sheet (Karachi and Multan)");
    expect(result.anomalies.map((a: { kind: string }) => a.kind)).toEqual(
      expect.arrayContaining(["one value per cell", "update", "insert", "delete"]),
    );
    expect(result.unreadableRows).toBe(4);
  });

  it("runs all five comparisons, and the differences are exactly the unreadable rows' money", async () => {
    const missing: number[] = [];
    await eachOf(["revenue_by_city", "best_customers", "top_products", "revenue_by_category", "monthly_revenue"], async (question) => {
      const { differences } = (await callTool("compare_designs", { question }, ali.token)).structuredContent;
      missing.push(differences.reduce((sum: number, d: { difference: number }) => sum + d.difference, 0));
    });
    expect(new Set(missing).size).toBe(1);
    expect(missing[0]).toBeGreaterThan(0);
  }, MANY_CALLS);
});

describe("when Neon doesn't answer", () => {
  it("gives a clear error with no database details", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const original = env.HYPERDRIVE;
    try {
      (env as { HYPERDRIVE: unknown }).HYPERDRIVE = { connectionString: "postgres://nobody:hidden-password@127.0.0.1:1/none" };
      const result = await callTool("describe_schema", {}, ali.token);
      expect(result.isError).toBe(true);
      expect(JSON.stringify(result)).not.toMatch(/127\.0\.0\.1|hidden-password|ECONN/);
      expect(JSON.stringify(log.mock.calls)).not.toContain("hidden-password");
    } finally {
      (env as { HYPERDRIVE: unknown }).HYPERDRIVE = original;
      log.mockRestore();
    }
  });
});
