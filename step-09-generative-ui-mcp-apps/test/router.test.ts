// Instruction 4: the router sends each company to its own database, tools don't know
// which one answered, and nothing ever falls back to the shared one.
import { env } from "cloudflare:workers";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { seedCompany } from "../db/seed-company";
import { companyTransaction, withDb } from "../src/db";
import ordersSource from "../src/orders.ts?raw";
import { findPlacement } from "../src/router";
import salesSource from "../src/sales.ts?raw";
import { callTool, mcp, mcpResponse } from "./helpers";
import { signUpAndConnect } from "./oauth";
import type { User } from "./two-companies";

const SHARED = env.TEST_OWNER_URL;
const DEDICATED = env.TEST_DEDICATED_OWNER_URL;
const register = (orgId: string, tier: string, binding: string | null) =>
  withDb(SHARED, (db) => db.query("INSERT INTO tenants (org_id, tier, database_binding) VALUES ($1, $2, $3)", [orgId, tier, binding]));
const ordersIn = (url: string, orgId: string) =>
  withDb(url, async (db) => (await db.query("SELECT COUNT(*)::int AS n FROM orders WHERE org_id = $1", [orgId])).rows[0].n);
const ORDER = { customer: "Rabia Cafe", items: [{ product: "Honey 500g", quantity: 1 }] };

let ali: User; // an ordinary company, with no row in the tenants table
let mega: User; // Mega Mart, with its own database

beforeAll(async () => {
  ali = await signUpAndConnect("Ali");
  mega = await signUpAndConnect("Mega");
  await register(mega.orgId, "dedicated", "HYPERDRIVE_MEGA_MART");
  await withDb(SHARED, (db) => seedCompany(db, ali.orgId));
  await withDb(DEDICATED, async (db) => {
    await seedCompany(db, mega.orgId);
    await db.query("UPDATE customers SET city = 'Mega City' WHERE org_id = $1", [mega.orgId]);
  });
}, 120_000);

describe("each company's calls reach its own database", () => {
  it("finds the place of both", async () => {
    expect(await findPlacement(ali.orgId)).toEqual({ tier: "shared", database: "HYPERDRIVE" });
    expect(await findPlacement(mega.orgId)).toEqual({ tier: "dedicated", database: "HYPERDRIVE_MEGA_MART" });
  });

  it("reads: Mega Mart's rows come from the dedicated database, Ali's from the shared one", async () => {
    const cities = async (user: User) =>
      new Set((await callTool("list_orders", { limit: 50 }, user.token)).structuredContent.orders.map((o: { city: string }) => o.city));
    expect(await cities(mega)).toEqual(new Set(["Mega City"]));
    expect(await cities(ali)).not.toContain("Mega City");
  });

  it("writes: a new order lands in the right database and nowhere else", async () => {
    const count = async () => ({
      megaInOwn: await ordersIn(DEDICATED, mega.orgId),
      megaInShared: await ordersIn(SHARED, mega.orgId),
      aliInShared: await ordersIn(SHARED, ali.orgId),
      aliInMegas: await ordersIn(DEDICATED, ali.orgId),
    });
    expect(await count()).toEqual({ megaInOwn: 110, megaInShared: 0, aliInShared: 110, aliInMegas: 0 });
    expect((await callTool("create_order", ORDER, mega.token)).isError).toBeFalsy();
    expect((await callTool("create_order", ORDER, ali.token)).isError).toBeFalsy();
    expect(await count()).toEqual({ megaInOwn: 111, megaInShared: 0, aliInShared: 111, aliInMegas: 0 });
  });

  it("the dedicated database has the same lock: another company sees no rows there", async () => {
    const { rows } = await withDb(env.HYPERDRIVE_MEGA_MART.connectionString, (db) =>
      companyTransaction(db, ali.orgId, () => db.query("SELECT 1 FROM orders")),
    );
    expect(rows).toEqual([]);
  });
});

describe("no tool knows the tier", () => {
  it("both companies get the same tools, word for word", async () => {
    const list = async (user: User) => (await mcp("tools/list", {}, undefined, user.token)).result.tools;
    expect(await list(mega)).toEqual(await list(ali));
  });

  it("the tools' code never mentions a tier, a binding or the router", () => {
    for (const source of [salesSource, ordersSource]) {
      expect(source).toContain("forTenant("); // we really are reading the tools' code
      expect(source).not.toMatch(/\btier\b|dedicated|hyperdrive|router|\bdatabase:|who\.database/i);
    }
  });
});

describe("no fallback to the shared database", () => {
  const bindings = env as unknown as Record<string, unknown>;
  const real = { mega: bindings.HYPERDRIVE_MEGA_MART, shared: bindings.HYPERDRIVE };
  const log = vi.spyOn(console, "error");
  afterEach(() => {
    bindings.HYPERDRIVE_MEGA_MART = real.mega;
    bindings.HYPERDRIVE = real.shared;
    log.mockReset();
  });
  const NOWHERE = { connectionString: "postgresql://sales_connector:x@localhost:1/none" };

  it.each([
    ["its binding is missing", undefined],
    ["its database can't be reached", NOWHERE],
  ])("a dedicated company's calls fail when %s", async (_why, broken) => {
    log.mockImplementation(() => {});
    bindings.HYPERDRIVE_MEGA_MART = broken;
    const before = await ordersIn(SHARED, mega.orgId);
    for (const [tool, args] of [["list_orders", {}], ["create_order", ORDER]] as const) {
      const result = await callTool(tool, args, mega.token);
      expect(result.isError, tool).toBe(true);
      // "The database didn't answer", not "you have no sales": the second would mean
      // that the shared database was asked instead.
      expect(result.content[0].text, tool).toMatch(/database didn't (answer|confirm)/);
      expect(result.content[0].text).not.toMatch(/HYPERDRIVE|localhost/); // the reason is in the logs, not the chat
    }
    expect(await ordersIn(SHARED, mega.orgId)).toBe(before);
    expect(log.mock.calls.flat().join("\n")).toContain(`org:${mega.orgId}`);
    // Ali's company doesn't notice.
    expect((await callTool("list_orders", {}, ali.token)).isError).toBeFalsy();
  });

  it("if the register can't be read, the request stops with 503 instead of guessing", async () => {
    log.mockImplementation(() => {});
    bindings.HYPERDRIVE = NOWHERE;
    expect((await mcpResponse("tools/list", {}, undefined, mega.token)).status).toBe(503);
  });
});

describe("the tenants table", () => {
  const asMega = (statement: string, values: unknown[] = []) =>
    withDb(env.HYPERDRIVE.connectionString, (db) => companyTransaction(db, mega.orgId, () => db.query(statement, values)));

  it("shows a company only its own row", async () => {
    await register("org_other", "shared", null);
    expect((await asMega("SELECT org_id FROM tenants")).rows).toEqual([{ org_id: mega.orgId }]);
  });

  it.each([
    "UPDATE tenants SET database_binding = 'HYPERDRIVE_OTHER'",
    "DELETE FROM tenants",
    "INSERT INTO tenants (org_id, tier) VALUES ('org_new', 'shared')",
  ])("can't be changed by the server: %s", async (statement) => {
    await expect(asMega(statement)).rejects.toThrow("permission denied for table tenants");
  });

  it.each([
    ["dedicated", null],
    ["dedicated", "HYPERDRIVE"], // the shared database is nobody's own
    ["dedicated", "postgresql://user:password@host/db"],
    ["shared", "HYPERDRIVE_MEGA_MART"],
  ])("refuses the tier %s with the binding %s", async (tier, binding) => {
    await expect(register("org_bad", tier, binding)).rejects.toThrow("binding_fits_tier");
  });
});
