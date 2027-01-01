// Step 09 instruction 5: the lists behind the order form, and that what the form sends
// is what create_order takes.
import { env } from "cloudflare:workers";
import { beforeAll, describe, expect, it } from "vitest";
import { seedCompany } from "../db/seed-company";
import { withDb } from "../src/db";
import { callTool } from "./helpers";
import { signUpAndConnect } from "./oauth";

type User = Awaited<ReturnType<typeof signUpAndConnect>>;
let ali: User;
let sara: User;
const MANY_CALLS = 180_000;

beforeAll(async () => {
  ali = await signUpAndConnect("Ali");
  sara = await signUpAndConnect("Sara");
  await withDb(env.TEST_OWNER_URL, (db) => seedCompany(db, ali.orgId));
}, MANY_CALLS);

const orders = async () =>
  (await withDb(env.TEST_OWNER_URL, (db) => db.query("SELECT COUNT(*)::int AS n FROM orders WHERE org_id = $1", [ali.orgId]))).rows[0].n;

describe("open_order_form", () => {
  it("gives the company's customers and today's prices, and saves nothing", async () => {
    const before = await orders();
    const { structuredContent, content } = await callTool("open_order_form", {}, ali.token);
    expect(structuredContent.customers).toContainEqual({ name: "Rabia Cafe", city: expect.any(String) });
    expect(structuredContent.products).toContainEqual({ name: "Honey 500g", price: expect.any(Number) });
    expect(structuredContent.moreRows).toBe(false);
    // The text alone is enough for an app that shows no screens.
    expect(content[0].text).toContain("Rabia Cafe");
    expect(content[0].text).toContain("Honey 500g");
    expect(await orders()).toBe(before);
  });

  it("offers names that create_order takes, at the same price", async () => {
    const { customers, products } = (await callTool("open_order_form", {}, ali.token)).structuredContent;
    const items = products.slice(0, 2).map((p: { name: string }) => ({ product: p.name, quantity: 2 }));
    const order = await callTool("create_order", { customer: customers[0].name, items }, ali.token);
    expect(order.isError).toBeFalsy();
    expect(order.structuredContent.total).toBe(2 * (products[0].price + products[1].price));
  });

  it("explains itself to a company with no customers", async () => {
    const result = await callTool("open_order_form", {}, sara.token);
    expect(result.isError).toBe(true);
    expect(result.content[0].text).toContain("no customers or no products");
  });
});
