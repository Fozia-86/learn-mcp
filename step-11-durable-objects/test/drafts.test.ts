// Step 11 instruction 4: a draft order built over several calls, then saved once.
import { env } from "cloudflare:workers";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { seedCompany } from "../db/seed-company";
import { withDb } from "../src/db";
import { userState } from "../src/user-state";
import { callTool, failsAfterLookup } from "./helpers";
import { signUpAndConnect } from "./oauth";

type User = Awaited<ReturnType<typeof signUpAndConnect>>;
let ali: User;
let sara: User;

beforeAll(async () => {
  [ali, sara] = await Promise.all([signUpAndConnect("Ali"), signUpAndConnect("Sara")]);
  await withDb(env.TEST_OWNER_URL, (db) => seedCompany(db, ali.orgId));
}, 180_000);
beforeEach(() => userState(ali).endSubmit(true)); // an empty draft

const call = (tool: string, args: Record<string, unknown> = {}, who = ali) => callTool(tool, args, who.token);
const add = (product: string, quantity: number, customer?: string) => call("add_to_draft", { product, quantity, customer });
const text = (result: { content: { text: string }[] }) => result.content[0].text;
const orderCount = async () =>
  (await withDb(env.TEST_OWNER_URL, (db) => db.query("SELECT COUNT(*)::int AS n FROM orders WHERE org_id = $1", [ali.orgId]))).rows[0].n;

describe("building the draft", () => {
  it("keeps what several calls put in, and saves nothing in Neon", async () => {
    const before = await orderCount();
    await add("Honey 500g", 2, "Rabia Cafe");
    await add("Black Tea 500g", 1);
    expect((await call("view_draft")).structuredContent).toEqual({
      customer: "Rabia Cafe",
      items: [{ product: "Honey 500g", quantity: 2 }, { product: "Black Tea 500g", quantity: 1 }],
    });
    expect(await orderCount()).toBe(before);
  });

  it("sets the quantity, so a repeated call changes nothing, and 0 takes the product out", async () => {
    await add("Honey 500g", 2, "Rabia Cafe");
    await add("honey 500g", 2);
    expect((await call("view_draft")).structuredContent.items).toEqual([{ product: "honey 500g", quantity: 2 }]);
    expect((await add("Honey 500g", 0)).structuredContent.items).toEqual([]);
  });

  it("loses nothing when many calls arrive at the same moment", async () => {
    await add("Product 0", 1, "Rabia Cafe");
    await Promise.all(Array.from({ length: 19 }, (_, i) => add(`Product ${i + 1}`, 1)));
    expect((await call("view_draft")).structuredContent.items).toHaveLength(20);
    expect(text(await add("One too many", 1))).toContain("20 products at most");
  });

  it("needs a customer first, and never mixes two customers", async () => {
    expect(text(await add("Honey 500g", 1))).toContain("no customer yet");
    await add("Honey 500g", 1, "Rabia Cafe");
    expect(text(await add("Honey 500g", 1, "Ahmed Traders"))).toContain("The draft is for Rabia Cafe");
  });

  it("is private: Sara sees an empty draft", async () => {
    await add("Honey 500g", 2, "Rabia Cafe");
    expect((await call("view_draft", {}, sara)).structuredContent).toEqual({ customer: null, items: [] });
  });
});

describe("submit_draft", () => {
  it("saves one order, then empties the draft", async () => {
    await add("Honey 500g", 2, "Rabia Cafe");
    const before = await orderCount();
    const { structuredContent: order } = await call("submit_draft");
    expect(order).toMatchObject({ customer: "Rabia Cafe", items: [{ product: "Honey 500g", quantity: 2 }] });
    expect(await orderCount()).toBe(before + 1);
    expect((await call("view_draft")).structuredContent.items).toEqual([]);
    expect(text(await call("submit_draft"))).toContain("nothing to submit");
  });

  it("makes one order when it is called twice at the same moment", async () => {
    await add("Honey 500g", 2, "Rabia Cafe");
    const before = await orderCount();
    const results = await Promise.all([call("submit_draft"), call("submit_draft")]);
    expect(results.filter((result) => !result.isError)).toHaveLength(1);
    expect(await orderCount()).toBe(before + 1);
  });

  it("keeps the draft when a product doesn't exist, and can be corrected", async () => {
    await add("Honey 500g", 1, "Rabia Cafe");
    await add("Gold Bar", 1);
    const before = await orderCount();
    expect(text(await call("submit_draft"))).toContain('No product is called "Gold Bar"');
    expect(await orderCount()).toBe(before);
    await add("Gold Bar", 0);
    expect((await call("submit_draft")).isError).toBeFalsy();
  });

  it("keeps the draft when the database fails, and says to check first", async () => {
    await add("Honey 500g", 1, "Rabia Cafe");
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const original = env.HYPERDRIVE;
    try {
      (env as { HYPERDRIVE: unknown }).HYPERDRIVE = failsAfterLookup(original);
      expect(text(await call("submit_draft"))).toContain("use list_orders to check");
    } finally {
      (env as { HYPERDRIVE: unknown }).HYPERDRIVE = original;
      log.mockRestore();
    }
    expect((await call("view_draft")).structuredContent.items).toHaveLength(1);
  });

  it("can't change or clear a draft while it is being submitted", async () => {
    await add("Honey 500g", 1, "Rabia Cafe");
    await userState(ali).startSubmit();
    expect(text(await add("Honey 500g", 9))).toContain("being submitted");
    expect(text(await call("clear_draft"))).toContain("being submitted");
  });
});

it("clear_draft empties the draft", async () => {
  await add("Honey 500g", 1, "Rabia Cafe");
  expect((await call("clear_draft")).structuredContent).toEqual({ customer: null, items: [] });
});
