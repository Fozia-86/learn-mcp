// Step 04 instruction 6: the admin-only tool refuses members. (That sales data
// stays inside one company is tested in sales.test.ts.)
import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { callTool } from "./helpers";
import { signUpAndConnect } from "./oauth";

describe("list_company_members (admins only)", () => {
  it("lets an admin see their company's members", async () => {
    const ali = await signUpAndConnect("Ali");
    const result = await callTool("list_company_members", {}, ali.token);
    expect(result.isError).toBeFalsy();
    expect(result.structuredContent.members).toEqual([
      expect.objectContaining({ name: "Ali", email: ali.email, role: "admin" }),
    ]);
  });

  it("refuses a member with a clear 403-style error", async () => {
    const sara = await signUpAndConnect("Sara");
    // Demote Sara to member. Her token stays the same; the role is re-read.
    await env.AUTH_DB.prepare("update member set role = 'member' where userId = ?").bind(sara.userId).run();
    const result = await callTool("list_company_members", {}, sara.token);
    expect(result.isError).toBe(true);
    expect(result.content[0].text).toMatch(/^403 Forbidden/);
  });
});
