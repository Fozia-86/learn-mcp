// Step 04 instruction 6: each user reaches only their own notes, and the
// admin-only tool refuses members.
import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { callTool } from "./helpers";
import { signUpAndConnect } from "./oauth";

describe("per-user notes", () => {
  it("one user can't read, list or delete another user's note, even with its ID", async () => {
    const ali = await signUpAndConnect("Ali");
    const sara = await signUpAndConnect("Sara");

    const created = await callTool(
      "create_note",
      { title: "Ali's private note", body: "Discount for Karachi Foods", kind: "general" },
      ali.token,
    );
    const id = created.structuredContent.note.id as string;

    // Sara knows the ID, but her key prefix is her own company and user.
    const read = await callTool("get_note", { id }, sara.token);
    expect(read.isError).toBe(true);

    const list = await callTool("list_notes", {}, sara.token);
    expect(list.structuredContent.notes.map((n: { id: string }) => n.id)).not.toContain(id);

    const deleted = await callTool("delete_note", { id }, sara.token);
    expect(deleted.isError).toBe(true);

    // Ali's note is untouched, and stored under his company and user.
    const mine = await callTool("get_note", { id }, ali.token);
    expect(mine.structuredContent.note.title).toBe("Ali's private note");
    expect(await env.NOTES.get(`org:${ali.orgId}:user:${ali.userId}:note:${id}`)).not.toBeNull();
  });
});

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
