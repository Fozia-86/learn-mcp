// Tests for the summarize_notes prompt, through MCP as a client would call it.
import { describe, expect, it } from "vitest";
import { mcp } from "./helpers";

describe("summarize_notes prompt", () => {
  it("is listed with one optional tag argument", async () => {
    const body = await mcp("prompts/list");
    const prompt = body.result.prompts.find((p: { name: string }) => p.name === "summarize_notes");
    expect(prompt).toBeDefined();
    expect(prompt.arguments).toEqual([expect.objectContaining({ name: "tag", required: false })]);
  });

  it("returns a user message that points the model at the notes tools", async () => {
    const body = await mcp("prompts/get", { name: "summarize_notes", arguments: {} }, "summarize_notes");
    const [message] = body.result.messages;
    expect(message.role).toBe("user");
    expect(message.content.text).toContain("all my notes");
    expect(message.content.text).toContain("list_notes");
    expect(message.content.text).toContain("get_note");
  });

  it("fills in the tag when one is given", async () => {
    const body = await mcp("prompts/get", { name: "summarize_notes", arguments: { tag: "call" } }, "summarize_notes");
    expect(body.result.messages[0].content.text).toContain('only my "call" notes');
  });

  it("refuses a tag that isn't a note kind", async () => {
    const body = await mcp("prompts/get", { name: "summarize_notes", arguments: { tag: "phone" } }, "summarize_notes");
    expect(body.error.code).toBe(-32602);
  });
});
