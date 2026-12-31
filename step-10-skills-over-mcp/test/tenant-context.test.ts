// Instruction 3: one company per token, checked on every request. Mostly negative
// tests: each one tries something that must NOT work.
import { env } from "cloudflare:workers";
import { beforeAll, describe, expect, it } from "vitest";
import { seedCompany } from "../db/seed-company";
import { withDb } from "../src/db";
import { callTool, mcp, mcpResponse } from "./helpers";
import { claimsOf, connect, getTokens, send, signUp, signUpAndConnect, BASE, type SignedIn } from "./oauth";
import { addSecondCompany, MARK, READS } from "./two-companies";

const addMember = (userId: string, orgId: string, role: string) =>
  env.AUTH_DB.prepare("insert into member (id, organizationId, userId, role, createdAt) values (?, ?, ?, ?, ?)")
    .bind(crypto.randomUUID(), orgId, userId, role, new Date().toISOString())
    .run();
const removeMember = (userId: string, orgId: string) =>
  env.AUTH_DB.prepare("delete from member where userId = ? and organizationId = ?").bind(userId, orgId).run();
const status = async (token: string) => (await mcpResponse("tools/list", {}, undefined, token)).status;

describe("the role is read on every request", () => {
  it("a demoted admin loses the admin tool on the next call, with the same token", async () => {
    const sara = await signUpAndConnect("Sara");
    expect((await callTool("list_company_members", {}, sara.token)).isError).toBeFalsy();
    await env.AUTH_DB.prepare("update member set role = 'member' where userId = ?").bind(sara.userId).run();
    const refused = await callTool("list_company_members", {}, sara.token);
    expect(refused.isError).toBe(true);
    expect(refused.content[0].text).toMatch(/^403 Forbidden/);
    // Still a member, so the rest of the server still answers.
    expect(await status(sara.token)).toBe(200);
  });
});

describe("a user in two companies", () => {
  let ali: SignedIn; // connected while in one company only
  let zara: SignedIn;
  beforeAll(async () => {
    ali = await signUpAndConnect("Ali");
    zara = await signUpAndConnect("Zara");
    await addMember(ali.userId, zara.orgId, "member");
  });

  it("sees no picker with one company, and picks with two", async () => {
    expect(ali.sawPicker).toBe(false);
    const first = await connect(ali.cookie, { company: ali.orgId });
    const second = await connect(ali.cookie, { company: zara.orgId });
    expect([first.sawPicker, first.orgId]).toEqual([true, ali.orgId]);
    expect([second.sawPicker, second.orgId]).toEqual([true, zara.orgId]);
    // The role belongs to the company too: admin in the first, member in the second.
    expect((await callTool("list_company_members", {}, first.token)).isError).toBeFalsy();
    expect((await callTool("list_company_members", {}, second.token)).isError).toBe(true);
  });

  it("a token keeps its company for life, also after a later pick and a refresh", async () => {
    const first = await connect(ali.cookie, { company: ali.orgId });
    await connect(ali.cookie, { company: zara.orgId });
    const renewed = await getTokens({
      grant_type: "refresh_token",
      refresh_token: first.refreshToken,
      client_id: first.clientId,
      resource: `${BASE}/mcp`,
    });
    expect(claimsOf(renewed.access_token).org_id).toBe(ali.orgId);
    const { members } = (await callTool("list_company_members", {}, renewed.access_token)).structuredContent;
    expect(members.map((m: { email: string }) => m.email)).toEqual([ali.email]);
  });

  it("removal from one company closes that company only", async () => {
    const inZara = await connect(ali.cookie, { company: zara.orgId });
    expect(await status(inZara.token)).toBe(200);
    await removeMember(ali.userId, zara.orgId);
    expect(await status(inZara.token)).toBe(403);
    expect(await status(ali.token)).toBe(200);
    // The browser session still points at Zara's company, so the picker asks again.
    const again = await connect(ali.cookie, { company: ali.orgId });
    expect([again.sawPicker, again.orgId]).toEqual([true, ali.orgId]);
  });
});

it("nobody can pick a company they don't belong to", async () => {
  const eve = await signUp("Eve");
  const zara = await signUpAndConnect("Zara");
  await addMember(eve.userId, (await signUpAndConnect("Omar")).orgId, "member"); // so Eve gets a picker
  await expect(connect(eve.cookie, { company: zara.orgId })).rejects.toThrow("pick company failed: 403");

  // Even with the session changed behind the picker's back, the approval is refused.
  await env.AUTH_DB.prepare("update session set activeOrganizationId = ? where userId = ?").bind(zara.orgId, eve.userId).run();
  await expect(connect(eve.cookie, { company: undefined })).rejects.toThrow(/failed: 403/);
});

it("the picker page is served, and can't be framed by another site", async () => {
  const response = await send("/select-company");
  expect(response.status).toBe(200);
  expect(response.headers.get("X-Frame-Options")).toBe("DENY");
});

describe("a tool's arguments can't choose a company", () => {
  it("no tool has an input for a company or a user", async () => {
    const { tools } = (await mcp("tools/list")).result;
    expect(tools.length).toBeGreaterThan(0);
    for (const tool of tools) {
      // Every property name, also inside nested objects and lists.
      const names = [...JSON.stringify(tool.inputSchema).matchAll(/"(\w+)":\{/g)].map((m) => m[1]);
      for (const name of names) expect(name, `${tool.name} takes "${name}"`).not.toMatch(/org|tenant|company|user/i);
    }
  });

  it("naming another company in the arguments changes nothing", async () => {
    const ali = await signUpAndConnect("Ali");
    const zara = await signUpAndConnect("Zara");
    await withDb(env.TEST_OWNER_URL, (db) => seedCompany(db, ali.orgId));
    await addSecondCompany(zara.orgId);
    const other = { org_id: zara.orgId, orgId: zara.orgId, company: zara.orgId, user_id: zara.userId, userId: zara.userId };
    for (const [tool, [args]] of Object.entries(READS)) {
      const own = await callTool(tool, args, ali.token);
      expect(own.isError, tool).toBeFalsy();
      const tried = await callTool(tool, { ...args, ...other }, ali.token);
      expect(tried, tool).toEqual(own);
      expect(JSON.stringify(tried), tool).not.toContain(MARK);
    }
    // And a write lands in Ali's company, never in Zara's.
    const count = (orgId: string) =>
      withDb(env.TEST_OWNER_URL, async (db) => (await db.query("SELECT COUNT(*)::int AS n FROM orders WHERE org_id = $1", [orgId])).rows[0].n);
    const before = [await count(ali.orgId), await count(zara.orgId)];
    const order = { customer: "Rabia Cafe", items: [{ product: "Honey 500g", quantity: 1 }] };
    expect((await callTool("create_order", { ...order, ...other }, ali.token)).isError).toBeFalsy();
    expect([await count(ali.orgId), await count(zara.orgId)]).toEqual([before[0] + 1, before[1]]);
  }, 120_000);
});
