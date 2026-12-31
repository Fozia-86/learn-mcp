// Instruction 5: company settings, invitations and members.
import { env } from "cloudflare:workers";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { withDb } from "../src/db";
import { tenantKey } from "../src/tenant";
import { callTool, mcpResponse } from "./helpers";
import { BASE, connect, send, signUp, signUpAndConnect, type SignedIn } from "./oauth";

// Some tests here call the server eight times in a row, and each call opens new connections
// to Neon. Far from its region that adds up to more than the usual 15 seconds. This only
// gives them longer to finish: a call that hangs still fails, and no check is skipped.
vi.setConfig({ testTimeout: 180_000 });

let ali: SignedIn; // admin of company A
let zara: SignedIn; // admin of company B
beforeAll(async () => {
  ali = await signUpAndConnect("Ali");
  zara = await signUpAndConnect("Zara");
});

const text = (result: { content: { text: string }[] }) => result.content[0].text;
const settingsOf = async (user: { token: string }) => (await callTool("get_company_settings", {}, user.token)).structuredContent.settings;
const DEFAULTS = { currency: "PKR", fiscalYearStartMonth: 7, salesThreshold: null };

// The browser part of an invitation. verify: what a real server does by email, and what
// we do by hand in D1, because this one sends no email.
const verify = (userId: string) => env.AUTH_DB.prepare("update user set emailVerified = 1 where id = ?").bind(userId).run();
const accept = (cookie: string, invitationId: string) =>
  send("/api/auth/organization/accept-invitation", {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: BASE, Cookie: cookie },
    body: JSON.stringify({ invitationId }),
  });
const invitationFor = async (email: string) =>
  (await env.AUTH_DB.prepare("select id from invitation where email = ? and status = 'pending'").bind(email).first<{ id: string }>())!.id;
// Invite someone, let them accept and connect to Ali's company.
async function join(name: string, role: string) {
  const person = await signUp(name);
  await verify(person.userId);
  expect((await callTool("invite_member", { email: person.email, role }, ali.token)).isError).toBeFalsy();
  expect((await accept(person.cookie, await invitationFor(person.email))).status).toBe(200);
  return { ...person, ...(await connect(person.cookie, { company: ali.orgId })) };
}

describe("company settings", () => {
  it("start with defaults, change one at a time, and stay inside the company", async () => {
    expect(await settingsOf(ali)).toEqual(DEFAULTS);
    await callTool("update_company_settings", { currency: "AED", salesThreshold: 500000 }, ali.token);
    expect(await settingsOf(ali)).toEqual({ ...DEFAULTS, currency: "AED", salesThreshold: 500000 });
    await callTool("update_company_settings", { fiscalYearStartMonth: 1 }, ali.token);
    expect(await settingsOf(ali)).toEqual({ currency: "AED", fiscalYearStartMonth: 1, salesThreshold: 500000 });
    await callTool("update_company_settings", { salesThreshold: null }, ali.token);
    expect((await settingsOf(ali)).salesThreshold).toBeNull();
    expect(await settingsOf(zara)).toEqual(DEFAULTS);
  });

  it("are read from the copy in KV, and a change clears the copy", async () => {
    const before = await settingsOf(zara);
    expect(await env.SETTINGS_CACHE.get(tenantKey(zara, "settings"), "json")).toEqual(before);
    // Change Neon behind the server's back: the copy still answers.
    await withDb(env.TEST_OWNER_URL, (db) => db.query("INSERT INTO company_settings (org_id, currency) VALUES ($1, 'EUR')", [zara.orgId]));
    expect((await settingsOf(zara)).currency).toBe("PKR");
    await callTool("update_company_settings", { fiscalYearStartMonth: 4 }, zara.token);
    expect(await settingsOf(zara)).toEqual({ currency: "EUR", fiscalYearStartMonth: 4, salesThreshold: null });
  });

  it("a broken copy is ignored", async () => {
    await env.SETTINGS_CACHE.put(tenantKey(zara, "settings"), '{"currency":"???"}');
    expect((await settingsOf(zara)).currency).toBe("EUR");
  });

  it.each([{}, { currency: "GOLD" }, { fiscalYearStartMonth: 13 }, { salesThreshold: -1 }])("refuse %j", async (bad) => {
    const result = await callTool("update_company_settings", bad, ali.token);
    expect(result.isError ?? Boolean(result.error)).toBe(true);
  });
});

describe("inviting", () => {
  it("adds the person only after they accept, with the invited role", async () => {
    const sara = await signUp("Sara");
    await verify(sara.userId);
    const invited = await callTool("invite_member", { email: sara.email.toUpperCase() }, ali.token);
    expect(invited.structuredContent).toMatchObject({ email: sara.email, role: "member", acceptAt: `${BASE}/invitations` });
    expect(text(invited)).toContain("No email was sent");
    expect((await callTool("list_company_members", {}, ali.token)).structuredContent.members).toHaveLength(1);

    expect((await accept(sara.cookie, await invitationFor(sara.email))).status).toBe(200);
    const { token } = await connect(sara.cookie, { company: ali.orgId });
    const { companies } = (await callTool("list_my_companies", {}, token)).structuredContent;
    expect(companies).toHaveLength(2);
    expect(companies).toContainEqual({ name: "Ali's company", role: "member", current: true });
    expect(companies).toContainEqual({ name: "Sara's company", role: "admin", current: false });
  });

  it("an unverified email can't accept, and nor can another person", async () => {
    const omar = await signUp("Omar");
    await callTool("invite_member", { email: omar.email }, ali.token);
    const id = await invitationFor(omar.email);
    expect((await accept(omar.cookie, id)).status).toBe(403); // right email, not verified
    const eve = await signUp("Eve");
    await verify(eve.userId);
    expect((await accept(eve.cookie, id)).status).toBe(403); // verified, but not the invited email
    await verify(omar.userId);
    expect((await accept(omar.cookie, id)).status).toBe(200);
    expect((await accept(omar.cookie, id)).status).toBe(400); // used once
  });

  it("refuses a second open invitation and someone who is already in", async () => {
    await callTool("invite_member", { email: "new@example.com" }, ali.token);
    expect(text(await callTool("invite_member", { email: "new@example.com", role: "admin" }, ali.token))).toContain("already has an open invitation as member");
    expect(text(await callTool("invite_member", { email: ali.email }, ali.token))).toContain("already in your company");
  });

  it("a person who joined another way can't get a second role by accepting", async () => {
    const nida = await signUp("Nida");
    await verify(nida.userId);
    await callTool("invite_member", { email: nida.email, role: "admin" }, ali.token);
    await env.AUTH_DB.prepare("insert into member (id, organizationId, userId, role, createdAt) values (?, ?, ?, 'member', ?)")
      .bind(crypto.randomUUID(), ali.orgId, nida.userId, new Date().toISOString())
      .run();
    expect((await accept(nida.cookie, await invitationFor(nida.email))).status).toBe(400);
  });
});

describe("removing", () => {
  it("closes the door on the next call, for that company only", async () => {
    const bilal = await join("Bilal", "member");
    expect((await mcpResponse("tools/list", {}, undefined, bilal.token)).status).toBe(200);
    expect((await callTool("remove_member", { email: bilal.email }, ali.token)).structuredContent.removed).toBe(true);
    expect((await mcpResponse("tools/list", {}, undefined, bilal.token)).status).toBe(403);
    const own = await connect(bilal.cookie, { company: (await ownCompany(bilal.userId)) });
    expect((await mcpResponse("tools/list", {}, undefined, own.token)).status).toBe(200);
  });
  const ownCompany = async (userId: string) =>
    (await env.AUTH_DB.prepare("select organizationId as id from member where userId = ?").bind(userId).first<{ id: string }>())!.id;

  it("cancels an open invitation, so it can't be accepted later", async () => {
    const hina = await signUp("Hina");
    await verify(hina.userId);
    await callTool("invite_member", { email: hina.email }, ali.token);
    const id = await invitationFor(hina.email);
    expect((await callTool("remove_member", { email: hina.email }, ali.token)).structuredContent).toMatchObject({ removed: false, invitationsCancelled: 1 });
    expect((await accept(hina.cookie, id)).status).toBe(400);
  });

  it("can't reach another company's people, and doesn't say that they exist", async () => {
    const refused = text(await callTool("remove_member", { email: zara.email }, ali.token));
    const nobody = text(await callTool("remove_member", { email: "nobody@example.com" }, ali.token));
    expect(refused.replace(zara.email, "X")).toBe(nobody.replace("nobody@example.com", "X"));
    expect((await mcpResponse("tools/list", {}, undefined, zara.token)).status).toBe(200);
  });

  it("an admin can't remove themselves, so the company always keeps an admin", async () => {
    expect(text(await callTool("remove_member", { email: ali.email }, ali.token))).toContain("can't remove yourself");
  });
});

it("a member gets a clear 403 from every admin tool, and nothing changes", async () => {
  const member = await join("Kamran", "member");
  const before = await settingsOf(ali);
  for (const [tool, args] of [
    ["list_company_members", {}],
    ["invite_member", { email: "friend@example.com", role: "admin" }],
    ["remove_member", { email: ali.email }],
    ["update_company_settings", { currency: "USD" }],
    ["update_company_playbook", { monthlyTarget: 1 }],
  ] as const) {
    const result = await callTool(tool, args, member.token);
    expect(result.isError, tool).toBe(true);
    expect(text(result), tool).toMatch(/^403 Forbidden/);
  }
  expect(await settingsOf(member)).toEqual(before); // reading is for everyone
  expect(await env.AUTH_DB.prepare("select 1 from invitation where email = 'friend@example.com'").first()).toBeNull();
  // An admin joined by invitation can do what the first admin can.
  const admin = await join("Amna", "admin");
  expect((await callTool("update_company_settings", { currency: "GBP" }, admin.token)).isError).toBeFalsy();
});

it("the invitations page is served, and can't be framed by another site", async () => {
  const response = await send("/invitations");
  expect(response.status).toBe(200);
  expect(response.headers.get("X-Frame-Options")).toBe("DENY");
});
