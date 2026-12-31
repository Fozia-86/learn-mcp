// Instruction 7: the cross-tenant suite. Two companies on one server: Ali's in the shared
// database, Mega Mart in its own. Each one attacks the other, through every way in that
// the server has. A test passes only when the attack FAILS.
//
// Every attack also proves that there was something to steal: "no rows" means nothing
// when the other company has no rows.
import { env } from "cloudflare:workers";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { companyTransaction, withDb } from "../../src/db";
import { QUESTIONS } from "../../src/sales";
import { tenantKey } from "../../src/tenant";
import { callTool, mcp, mcpResponse } from "../helpers";
import { BASE, connect, getTokens, send, signUp, signUpAndConnect, type SignedIn } from "../oauth";
import { addSecondCompany, READS, readEverything, WRITES } from "../two-companies";

// Many calls in one test, each with its own connections to Neon.
vi.setConfig({ testTimeout: 180_000, hookTimeout: 180_000 });

interface Company {
  user: SignedIn; // its admin
  mark: string; // starts every customer, category and product name of this company
  secretOrder: number; // an order number that only this company has
  ownerUrl: string; // its database as the owner, to look behind the server's back
  hyperdrive: Hyperdrive; // its database as the server connects to it
}
const companies = {} as Record<"shared" | "dedicated", Company>;
const ALL_TOOLS = [...Object.keys(READS), ...WRITES];

beforeAll(async () => {
  const ali = await signUpAndConnect("Ali");
  const mega = await signUpAndConnect("Mega");
  await withDb(env.TEST_OWNER_URL, (db) =>
    db.query("INSERT INTO tenants (org_id, tier, database_binding) VALUES ($1, 'dedicated', 'HYPERDRIVE_MEGA_MART')", [mega.orgId]),
  );
  companies.shared = { user: ali, mark: "ALI-ONLY", secretOrder: 700001, ownerUrl: env.TEST_OWNER_URL, hyperdrive: env.HYPERDRIVE };
  companies.dedicated = {
    user: mega,
    mark: "MEGA-ONLY",
    secretOrder: 800001,
    ownerUrl: env.TEST_DEDICATED_OWNER_URL,
    hyperdrive: env.HYPERDRIVE_MEGA_MART,
  };
  for (const { user, mark, secretOrder, ownerUrl } of Object.values(companies)) {
    await addSecondCompany(user.orgId, mark, ownerUrl);
    await withDb(ownerUrl, async (db) => {
      // Two companies may both have an order 1055, so each gets one number of its own.
      await db.query(
        `INSERT INTO orders (org_id, order_id, customer_id, order_date) OVERRIDING SYSTEM VALUE
         SELECT org_id, $2, customer_id, order_date FROM orders WHERE org_id = $1 AND order_id = 1055`,
        [user.orgId, secretOrder],
      );
      await db.query(
        `INSERT INTO order_items (org_id, order_id, product_id, quantity, unit_price)
         SELECT org_id, $2, product_id, quantity, unit_price FROM order_items WHERE org_id = $1 AND order_id = 1055`,
        [user.orgId, secretOrder],
      );
    });
  }
});

const text = (result: { content: { text: string }[] }) => result.content[0].text;

describe.each([
  ["shared", "dedicated"],
  ["dedicated", "shared"],
] as const)("the %s company attacks the %s one", (attackerTier, targetTier) => {
  let me: SignedIn;
  let target: Company;
  beforeAll(() => {
    me = companies[attackerTier].user;
    target = companies[targetTier];
  });

  it("every reading tool shows only the caller's own data", async () => {
    // At the same time, so a mix-up between two running requests would show here too.
    const [mine, theirs] = (await Promise.all([readEverything(me), readEverything(target.user)])).map((answers) => JSON.stringify(answers));
    // The secrets are there for their owner, and for nobody else.
    for (const secret of [target.mark, target.user.email]) {
      expect(theirs).toContain(secret);
      expect(mine).not.toContain(secret);
    }
  });

  it("a guessed order number finds nothing, and doesn't say that it exists", async () => {
    const find = (orderId: number, user: SignedIn) => callTool("list_orders", { orderId }, user.token);
    expect((await find(target.secretOrder, target.user)).structuredContent.orders).toHaveLength(1);
    const guessed = await find(target.secretOrder, me);
    expect(guessed.structuredContent.orders).toEqual([]);
    expect(guessed).toEqual(await find(999_999, me)); // a number that nobody has
  });

  it("the other company's bookmark (cursor) opens only the caller's own pages", async () => {
    const { nextCursor } = (await callTool("list_orders", { limit: 5 }, target.user.token)).structuredContent;
    const { orders } = (await callTool("list_orders", { limit: 50, cursor: nextCursor }, me.token)).structuredContent;
    expect(orders.length).toBeGreaterThan(0);
    expect(JSON.stringify(orders)).not.toContain(target.mark);
  });

  it("an order can't use the other company's customer or product", async () => {
    const order = (customer: string, product: string, user: SignedIn) =>
      callTool("create_order", { customer, items: [{ product, quantity: 1 }] }, user.token);
    const { mark } = companies[attackerTier];
    const customer = `${target.mark} Rabia Cafe`;
    const product = `${target.mark} Honey 500g`;
    expect(text(await order(customer, product, me))).toContain("No customer is called");
    expect(text(await order(`${mark} Rabia Cafe`, product, me))).toContain("No product is called");
    expect((await order(customer, product, target.user)).isError).toBeFalsy(); // both names are real
  });

  it("the other company's people can't be removed, and inviting one doesn't say who they are", async () => {
    const { email, token } = target.user;
    const nobody = "nobody@example.com";
    const remove = async (address: string) => text(await callTool("remove_member", { email: address }, me.token)).replace(address, "EMAIL");
    expect(await remove(email)).toBe(await remove(nobody));
    expect((await mcpResponse("tools/list", {}, undefined, token)).status).toBe(200); // still in
    const invite = async (address: string) => {
      const answer = text(await callTool("invite_member", { email: address }, me.token)).replaceAll(address, "EMAIL");
      await callTool("remove_member", { email: address }, me.token);
      return answer;
    };
    expect(await invite(email)).toBe(await invite(nobody));
  });

  it("changing settings changes only the caller's company, in Neon and in KV", async () => {
    const settings = async (user: SignedIn) => (await callTool("get_company_settings", {}, user.token)).structuredContent.settings;
    const before = await settings(target.user);
    await callTool("update_company_settings", { currency: "SAR", salesThreshold: 123 }, me.token);
    expect((await settings(me)).currency).toBe("SAR");
    expect(await settings(target.user)).toEqual(before); // from the copy
    await env.SETTINGS_CACHE.delete(tenantKey(target.user, "settings"));
    expect(await settings(target.user)).toEqual(before); // from the database
  });

  it("adding a document under the same name replaces only the caller's own", async () => {
    const ask = async (user: SignedIn) => (await callTool("search_sales_policy", { question: "Can opened items be returned?" }, user.token)).structuredContent;
    const mine = `${companies[attackerTier].mark} Opened items are welcome back.`;
    const before = await ask(target.user);
    expect(before.passages[0].content).toContain(target.mark);
    const added = await callTool("add_policy_document", { documentId: "returns", text: `# Returns policy\n1. ${mine}` }, me.token);
    expect(added.structuredContent.replaced).toBe(true); // the caller had one with this name too
    expect((await ask(me)).passages.map((p: { content: string }) => p.content)).toEqual([mine]);
    expect(await ask(target.user)).toEqual(before);
  });

  it("every KV key belongs to one company, and no name can be bent into another's", async () => {
    await callTool("get_company_settings", {}, me.token);
    await callTool("get_company_settings", {}, target.user.token);
    const { keys } = await env.SETTINGS_CACHE.list();
    const names = keys.map((key) => key.name);
    expect(names).toContain(tenantKey(target.user, "settings"));
    const owners = [me.orgId, target.user.orgId].map((orgId) => `org:${orgId}:`);
    for (const name of names) expect(owners.some((owner) => name.startsWith(owner)), name).toBe(true);
    // Tricks with ":" and "/" stay inside the caller's own part of the store.
    for (const trick of [`org:${target.user.orgId}:settings`, `../${target.user.orgId}/settings`, `:${target.user.orgId}:settings`]) {
      expect(tenantKey(me, trick).startsWith(`org:${me.orgId}:`)).toBe(true);
      expect(tenantKey(me, trick).split(":")).toHaveLength(3);
    }
  });

  it("a query that lost its WHERE still finds nothing of theirs: row-level security blocks it", async () => {
    // The worst case: the attacker's transaction, inside the TARGET's own database.
    const run = <T>(orgId: string, work: (sql: (query: string, values?: unknown[]) => Promise<unknown[]>) => Promise<T>) =>
      withDb(target.hyperdrive.connectionString, (db) =>
        companyTransaction(db, orgId, () => work(async (query, values) => (await db.query(query, values)).rows), { readOnly: true }),
      );
    for (const table of ["orders", "order_items", "customers", "products", "categories", "company_settings", "company_playbook", "staging.flat_sales", "policy_documents", "policy_passages"]) {
      const theirs = `SELECT 1 FROM ${table} WHERE org_id = '${target.user.orgId}'`;
      expect((await run(target.user.orgId, (sql) => sql(theirs))).length, `${table} is empty: nothing to steal`).toBeGreaterThan(0);
      expect(await run(me.orgId, (sql) => sql(theirs)), table).toEqual([]);
    }
    // The tools' own queries, with the company filter taken out.
    for (const [question, { sql: query }] of Object.entries(QUESTIONS)) {
      const broken = query.replaceAll(/\b\w\.org_id = \$1/g, "$1::text IS NOT NULL");
      expect(broken, question).not.toBe(query);
      const values = (orgId: string) => [orgId, null, null, 50];
      expect((await run(target.user.orgId, (sql) => sql(broken, values(target.user.orgId)))).length, question).toBeGreaterThan(0);
      expect(JSON.stringify(await run(me.orgId, (sql) => sql(broken, values(me.orgId)))), question).not.toContain(target.mark);
    }
  });

  it("naming the other company in the arguments changes nothing", async () => {
    const { orgId, userId } = target.user;
    const other = { orgId, org_id: orgId, company: orgId, tenant: orgId, userId, user_id: userId };
    for (const [tool, [args]] of Object.entries(READS)) {
      expect(await callTool(tool, { ...args, ...other }, me.token), tool).toEqual(await callTool(tool, args, me.token));
    }
  });

  it("the ui:// pages are the same for every company and hold nobody's data", async () => {
    // Step 9's widgets are the only resources. Any other resource fails here, and needs
    // an attack of its own.
    const { result } = await mcp("resources/list", {}, undefined, me.token);
    expect(result.resources.length).toBeGreaterThan(0);
    for (const { uri } of result.resources as { uri: string }[]) {
      expect(uri).toMatch(/^ui:\/\/stockroom\//);
      const read = async (token: string) => (await mcp("resources/read", { uri }, uri, token)).result.contents[0].text as string;
      const mine = await read(me.token);
      expect(mine === (await read(target.user.token)), uri).toBe(true);
      expect(mine.includes(target.user.orgId), uri).toBe(false);
    }
  });

  it("each company gets only its own playbook, through every way to a skill", async () => {
    const PLAYBOOK = "skill://company-playbook/SKILL.md";
    const everyWay = async (token: string) => {
      const list = (await mcp("skills/list", {}, undefined, token)).result;
      const get = (await mcp("skills/get", { uri: PLAYBOOK }, PLAYBOOK, token)).result;
      const read = (await mcp("resources/read", { uri: PLAYBOOK }, PLAYBOOK, token)).result;
      return { list, get, read };
    };
    // At the same time, so a mix-up between two running requests would show here too.
    const [mine, theirs] = await Promise.all([everyWay(me.token), everyWay(target.user.token)]);
    expect(theirs.read.contents[0].text).toContain(target.mark); // there is something to steal
    expect(JSON.stringify(mine)).not.toContain(target.mark);
    // The list holds no company text, but its fingerprint would show the wrong playbook.
    const digest = (list: { skills: { uri: string; resources: { digest: string }[] }[] }) => list.skills.find((skill) => skill.uri === PLAYBOOK)?.resources[0].digest;
    expect(digest(mine.list)).toBeTruthy();
    expect(digest(mine.list)).not.toBe(digest(theirs.list));
    for (const answer of [...Object.values(mine), ...Object.values(theirs)]) expect(answer.cacheScope).toBe("private");
  });

  it("changing the playbook changes only the caller's company", async () => {
    const PLAYBOOK = "skill://company-playbook/SKILL.md";
    const read = async (token: string) => (await mcp("resources/read", { uri: PLAYBOOK }, PLAYBOOK, token)).result.contents[0].text;
    const before = await read(target.user.token);
    const other = { orgId: target.user.orgId, org_id: target.user.orgId };
    const saved = await callTool("update_company_playbook", { monthlyTarget: 123456, ...other }, me.token);
    expect(saved.isError).toBeFalsy();
    expect(await read(me.token)).toContain("> 123456");
    expect(await read(target.user.token)).toBe(before);
  });

  it("the only template is the skills' one, and no address can be guessed", async () => {
    // The skills template (step 10) has no company in it. Anything else that is added
    // fails here, and needs an attack of its own.
    const { result } = await mcp("resources/templates/list", {}, undefined, me.token);
    expect(result.resourceTemplates.map((template: { uriTemplate: string }) => template.uriTemplate)).toEqual(["skill://{+path}"]);
    const prompts = await mcp("prompts/list", {}, undefined, me.token);
    expect(prompts.error ?? prompts.result.prompts).toSatisfy((x: unknown) => (Array.isArray(x) ? x.length === 0 : Boolean(x)));
    const { orgId } = target.user;
    for (const uri of [`org://${orgId}/settings`, `org:${orgId}:settings`, `note://${orgId}/1`, `notes://${orgId}`, `ui://${orgId}/orders`, `skill://${orgId}/SKILL.md`, `skill://${orgId}/company-playbook/SKILL.md`]) {
      expect((await mcp("resources/read", { uri }, uri, me.token)).error, uri).toBeTruthy();
    }
    expect((await mcp("prompts/get", { name: orgId }, orgId, me.token)).error).toBeTruthy();
  });

  it("a user can't switch to a company they don't belong to", async () => {
    const { orgId } = target.user;
    // By the browser: neither the picker's call nor a session changed behind its back.
    const eve = await signUp("Eve");
    const headers = { "Content-Type": "application/json", Origin: BASE, Cookie: eve.cookie };
    const pick = await send("/api/auth/organization/set-active", { method: "POST", headers, body: JSON.stringify({ organizationId: orgId }) });
    expect(pick.status).toBe(403);
    await env.AUTH_DB.prepare("update session set activeOrganizationId = ? where userId = ?").bind(orgId, eve.userId).run();
    await expect(connect(eve.cookie, { company: orgId })).rejects.toThrow("403");
    // By the token: change its company, and the signature no longer fits.
    const [head, body, signature] = me.token.split(".");
    const claims = JSON.parse(atob(body.replaceAll("-", "+").replaceAll("_", "/")));
    const forged = btoa(JSON.stringify({ ...claims, org_id: orgId })).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
    expect((await mcpResponse("tools/list", {}, undefined, `${head}.${body}.${signature}`)).status).toBe(200);
    expect((await mcpResponse("tools/list", {}, undefined, `${head}.${forged}.${signature}`)).status).toBe(401);
  });

  it("a removed person gets nothing: not with the old token, a new one or a new connection", async () => {
    const { orgId, token: admin } = target.user;
    // Sara belongs to both companies, so she keeps one after the removal.
    const sara = await signUp("Sara");
    for (const company of [me.orgId, orgId]) {
      await env.AUTH_DB.prepare("insert into member (id, organizationId, userId, role, createdAt) values (?, ?, ?, 'admin', ?)")
        .bind(crypto.randomUUID(), company, sara.userId, new Date().toISOString())
        .run();
    }
    const theirs = await connect(sara.cookie, { company: orgId });
    const mine = await connect(sara.cookie, { company: me.orgId });
    expect((await callTool("list_orders", {}, theirs.token)).isError).toBeFalsy();

    expect((await callTool("remove_member", { email: sara.email }, admin)).structuredContent.removed).toBe(true);
    for (const tool of ALL_TOOLS) {
      const refused = await mcpResponse("tools/call", { name: tool, arguments: READS[tool]?.[0] ?? {} }, tool, theirs.token);
      expect(refused.status, tool).toBe(403);
      expect(await refused.text(), tool).not.toContain(target.mark);
    }
    // A refresh token may still make a new token. The door reads the member table, so it stays shut.
    const renewed = await getTokens({
      grant_type: "refresh_token",
      refresh_token: theirs.refreshToken,
      client_id: theirs.clientId,
      resource: `${BASE}/mcp`,
    }).catch(() => null);
    if (renewed) expect((await mcpResponse("tools/list", {}, undefined, renewed.access_token)).status).toBe(403);
    await expect(connect(sara.cookie, { company: orgId })).rejects.toThrow("403");
    // Her other company is not affected.
    expect((await callTool("list_orders", {}, mine.token)).isError).toBeFalsy();
  });
});

it("this suite knows every tool, so a new one can't be forgotten", async () => {
  const { tools } = (await mcp("tools/list", {}, undefined, companies.shared.user.token)).result;
  expect(tools.map((tool: { name: string }) => tool.name).sort()).toEqual([...ALL_TOOLS].sort());
});
