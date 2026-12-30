// Step 06 instruction 6: the query check. Row-level security hides a query that
// forgot "WHERE org_id = $1", so the data matrix can't see that mistake. Here we take
// the lock off: the same tools run as the owner role, which bypasses row-level
// security. Now only the queries' own filters keep the companies apart.
// This is a test database that is deleted after the run. Never do it anywhere else.
import { env } from "cloudflare:workers";
import { afterAll, beforeAll, expect, it } from "vitest";
import { seedCompany } from "../db/seed-company";
import { withDb } from "../src/db";
import { tenantKey } from "../src/tenant";
import { callTool } from "./helpers";
import { signUpAndConnect } from "./oauth";
import { addPolicy, addSecondCompany, MARK, readEverything, type User } from "./two-companies";

let ali: User;
let withLock: Record<string, unknown>;
const binding = env.HYPERDRIVE;
const connectAs = (hyperdrive: { connectionString: string }) => {
  (env as { HYPERDRIVE: unknown }).HYPERDRIVE = hyperdrive;
};
const MANY_CALLS = 120_000;

beforeAll(async () => {
  ali = await signUpAndConnect("Ali");
  const zara = await signUpAndConnect("Zara");
  await withDb(env.TEST_OWNER_URL, async (db) => {
    await seedCompany(db, ali.orgId);
    await addPolicy(db, ali.orgId, "Opened items cannot be returned.");
  });
  await addSecondCompany(zara.orgId);
  withLock = await readEverything(ali);
  connectAs({ connectionString: env.TEST_OWNER_URL });
}, MANY_CALLS);
afterAll(() => connectAs(binding));

it("really runs without row-level security", async () => {
  // If this role obeyed the policies, every check below would pass and prove nothing.
  const { rows } = await withDb(env.HYPERDRIVE.connectionString, (db) =>
    db.query("SELECT rolbypassrls, (SELECT COUNT(DISTINCT org_id)::int FROM orders) > 1 AS sees_all FROM pg_roles WHERE rolname = current_user"),
  );
  expect(rows).toEqual([{ rolbypassrls: true, sees_all: true }]);
});

it("every reading query names the company itself", async () => {
  // Without this, the settings would come from the copy in KV and no query would run.
  await env.SETTINGS_CACHE.delete(tenantKey(ali, "settings"));
  const withoutLock = await readEverything(ali);
  for (const [call, answer] of Object.entries(withoutLock)) {
    expect(answer, `${call} reads another company's rows: a query has no org_id filter`).toEqual(withLock[call]);
  }
}, MANY_CALLS);

it("create_order finds only your own customers and products", async () => {
  const order = (customer: string, product: string) =>
    callTool("create_order", { customer, items: [{ product, quantity: 1 }] }, ali.token);
  expect((await order(`${MARK} Rabia Cafe`, "Honey 500g")).content[0].text).toContain("No customer is called");
  const noProduct = await order("Rabia Cafe", `${MARK} Honey 500g`);
  expect(noProduct.content[0].text).toContain("No product is called");
  // The list of product names in that answer is Ali's own too.
  expect(noProduct.content[0].text.replace(`${MARK} Honey 500g`, "")).not.toContain(MARK);
  expect((await order("Rabia Cafe", "Honey 500g")).isError).toBeFalsy();
}, MANY_CALLS);
