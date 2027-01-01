// Step 05 instruction 5: the demo sales can be copied into another company.
import { env } from "cloudflare:workers";
import { expect, it } from "vitest";
import { seedCompany } from "../db/seed-company";
import { withDb } from "../src/db";

it("copies every table once, and refuses a second time", async () => {
  const org = `org_seed_${crypto.randomUUID()}`;
  const copied = await withDb(env.TEST_OWNER_URL, (db) => seedCompany(db, org));
  expect(copied).toEqual({
    customers: 10,
    categories: 4,
    products: 13,
    orders: 110,
    order_items: 180,
    "staging.flat_sales": 176,
  });
  await expect(withDb(env.TEST_OWNER_URL, (db) => seedCompany(db, org))).rejects.toThrow("already has sales data");
});

it("refuses to copy the demo company onto itself", async () => {
  await expect(withDb(env.TEST_OWNER_URL, (db) => seedCompany(db, "org_demo"))).rejects.toThrow("your own company");
});
