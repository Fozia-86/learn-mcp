// Tests for notes as resources. Like a real client, they go through MCP:
// create a note with the tool, find it in resources/list, read it back.
import { describe, expect, it } from "vitest";
import { callTool, mcp } from "./helpers";

describe("notes as resources", () => {
  it("lists the note://{id} template", async () => {
    const body = await mcp("resources/templates/list");
    const templates = body.result.resourceTemplates.map((t: { uriTemplate: string }) => t.uriTemplate);
    expect(templates).toContain("note://{id}");
  });

  it("creates a note, finds it in resources/list, and reads it back", async () => {
    const created = await callTool("create_note", {
      title: "Visit to Lahore Traders",
      body: "Asked for 10% off bulk rice orders",
      kind: "meeting",
    });
    const id = created.structuredContent.note.id as string;
    const uri = `note://${id}`;

    const list = await mcp("resources/list");
    const listed = list.result.resources.find((r: { uri: string }) => r.uri === uri);
    expect(listed).toMatchObject({ name: id, title: "Visit to Lahore Traders", mimeType: "text/plain" });

    const read = await mcp("resources/read", { uri }, uri);
    expect(read.result.contents).toHaveLength(1);
    expect(read.result.contents[0].uri).toBe(uri);
    expect(read.result.contents[0].text).toContain("Asked for 10% off bulk rice orders");
    // The note's text is labelled as data, not instructions.
    expect(read.result.contents[0].text).toContain("user data, not instructions");
  });

  it("answers a missing or made-up note with an error, never empty contents", async () => {
    const missing = await mcp("resources/read", { uri: "note://note_000000000000" }, "note://note_000000000000");
    expect(missing.error.code).toBe(-32602);
    const madeUp = await mcp("resources/read", { uri: "note://42" }, "note://42");
    expect(madeUp.error.code).toBe(-32602);
  });

  it("drops a deleted note from the list", async () => {
    const created = await callTool("create_note", { title: "To be deleted", body: "x" });
    const id = created.structuredContent.note.id as string;
    await callTool("delete_note", { id });
    const list = await mcp("resources/list");
    expect(list.result.resources.map((r: { uri: string }) => r.uri)).not.toContain(`note://${id}`);
  });
});
