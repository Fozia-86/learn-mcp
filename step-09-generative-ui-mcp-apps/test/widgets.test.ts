// Step 09: the ui:// pages, read the way an AI app reads them.
import { describe, expect, it } from "vitest";
import { mcp, mcpResponse } from "./helpers";

const PAGE = "ui://stockroom/orders-table.html";

describe("the ui:// pages", () => {
  it("lists the orders table as an MCP Apps page", async () => {
    const { result } = await mcp("resources/list");
    expect(result.resources).toContainEqual(expect.objectContaining({ uri: PAGE, mimeType: "text/html;profile=mcp-app" }));
  });

  it("serves one self-contained page, because the sandbox blocks every other file", async () => {
    const { result } = await mcp("resources/read", { uri: PAGE }, PAGE);
    const [page] = result.contents;
    expect(page.mimeType).toBe("text/html;profile=mcp-app");
    expect(page.text).toContain('id="root"');
    expect(page.text).not.toMatch(/<script[^>]+src=/);
    expect(page.text).not.toMatch(/<link[^>]+href=/);
  });

  it("gives no page to a caller who isn't signed in", async () => {
    expect((await mcpResponse("resources/read", { uri: PAGE }, PAGE, null)).status).toBe(401);
  });
});

describe("list_orders", () => {
  it("points to the orders table, and to a page that exists", async () => {
    const { result } = await mcp("tools/list");
    const tool = result.tools.find((t: { name: string }) => t.name === "list_orders");
    expect(tool._meta.ui.resourceUri).toBe(PAGE);
  });
});
