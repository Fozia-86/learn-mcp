// Step 11 instruction 5: at most 20 write calls a minute for each user, counted exactly.
import { env } from "cloudflare:workers";
import { runInDurableObject } from "cloudflare:test";
import { beforeAll, describe, expect, it } from "vitest";
import { userState } from "../src/user-state";
import { callTool, mcp } from "./helpers";
import { signUpAndConnect } from "./oauth";
import { WRITES } from "./two-companies";

const box = (userId: string, orgId = "org_A") => userState({ orgId, userId });
const calls = (userId: string, count: number) => Promise.all(Array.from({ length: count }, () => box(userId).takeWriteCall()));
const allowed = (results: { ok: boolean }[]) => results.filter((result) => result.ok).length;
// Make this user's last calls look `ms` older, instead of waiting for a minute.
const makeOlder = (userId: string, ms: number) =>
  runInDurableObject(box(userId), (_, state) => {
    state.storage.kv.put("writeCalls", state.storage.kv.get<number[]>("writeCalls")!.map((time) => time - ms));
  });

describe("the count in the object", () => {
  it("lets exactly 20 of 50 simultaneous calls through", async () => {
    expect(allowed(await calls("at-once", 50))).toBe(20);
  });

  it("counts each user alone, and the same user alone in each company", async () => {
    await calls("busy", 20);
    expect((await box("busy").takeWriteCall()).ok).toBe(false);
    expect((await box("calm").takeWriteCall()).ok).toBe(true);
    expect((await box("busy", "org_B").takeWriteCall()).ok).toBe(true);
  });

  it("says how long to wait, and opens again after that", async () => {
    await calls("waits", 20);
    await makeOlder("waits", 45_000);
    const refused = await box("waits").takeWriteCall();
    expect(refused).toMatchObject({ ok: false });
    if (!refused.ok) expect(refused.retryAfterSeconds).toBeGreaterThan(10), expect(refused.retryAfterSeconds).toBeLessThanOrEqual(15);
    await makeOlder("waits", 15_000);
    expect(allowed(await calls("waits", 25))).toBe(20);
  });
});

describe("the tools", () => {
  let ali: Awaited<ReturnType<typeof signUpAndConnect>>;
  beforeAll(async () => {
    ali = await signUpAndConnect("Ali");
    await Promise.all(Array.from({ length: 20 }, () => userState(ali).takeWriteCall()));
  });

  // Arguments that each tool's schema takes, so the call reaches the limit.
  const ARGS: Record<string, Record<string, unknown>> = {
    add_policy_document: { documentId: "returns", text: "# Returns\n\n1. Opened items can be returned within 30 days." },
    add_to_draft: { customer: "Rabia Cafe", product: "Honey 500g", quantity: 1 },
    clear_draft: {},
    create_order: { customer: "Rabia Cafe", items: [{ product: "Honey 500g", quantity: 1 }] },
    invite_member: { email: "new@example.com", role: "member" },
    remove_member: { email: "new@example.com" },
    submit_draft: {},
    update_company_playbook: { monthlyTarget: 1000 },
    update_company_settings: { salesThreshold: 5000 },
  };

  it.each(WRITES)("%s is refused over the limit, with the seconds to wait", async (tool) => {
    const result = await callTool(tool, ARGS[tool], ali.token);
    expect(result.isError).toBe(true);
    expect(result.content[0].text).toMatch(/^Too many changes: .*This call did nothing\. Wait \d+ seconds/);
  });

  it("every tool that isn't read-only is in that list", async () => {
    const { tools } = (await mcp("tools/list", {}, undefined, ali.token)).result;
    const writing = tools.filter((t: { annotations: { readOnlyHint: boolean } }) => !t.annotations.readOnlyHint).map((t: { name: string }) => t.name);
    expect(writing.sort()).toEqual([...WRITES].sort());
  });

  it("reading still works", async () => {
    expect((await callTool("view_draft", {}, ali.token)).isError).toBeFalsy();
  });

  it("writes nothing when the count can't be reached", async () => {
    const original = env.USER_STATE;
    try {
      (env as { USER_STATE: unknown }).USER_STATE = { getByName: () => ({ takeWriteCall: () => Promise.reject(new Error("down")) }) };
      expect((await callTool("clear_draft", {}, ali.token)).content[0].text).toContain("nothing was changed");
    } finally {
      (env as { USER_STATE: unknown }).USER_STATE = original;
    }
  });
});
