// Step 09: the ui:// pages, read the way an AI app reads them.
import { describe, expect, it } from "vitest";
import { mcp, mcpResponse } from "./helpers";

const PAGE = "ui://stockroom/orders-table.html";
// Each page with the tool that opens it.
const OPENED_BY = {
  list_orders: PAGE,
  get_sales_summary: "ui://stockroom/sales-chart.html",
  open_order_form: "ui://stockroom/order-form.html",
};
const PAGES = Object.values(OPENED_BY);

describe("the ui:// pages", () => {
  it.each(PAGES)("lists %s as an MCP Apps page", async (uri) => {
    const { result } = await mcp("resources/list");
    expect(result.resources).toContainEqual(expect.objectContaining({ uri, mimeType: "text/html;profile=mcp-app" }));
  });

  it.each(PAGES)("serves %s as one self-contained page, because the sandbox blocks every other file", async (uri) => {
    const { result } = await mcp("resources/read", { uri }, uri);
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

describe("the tools", () => {
  it.each(Object.entries(OPENED_BY))("%s points to %s, and no other tool opens a page", async (name, uri) => {
    const { result } = await mcp("tools/list");
    const tools: { name: string; _meta?: { ui?: { resourceUri?: string } } }[] = result.tools;
    expect(tools.find((tool) => tool.name === name)?._meta?.ui?.resourceUri).toBe(uri);
    expect(tools.filter((tool) => tool._meta?.ui).map((tool) => tool.name).sort()).toEqual(Object.keys(OPENED_BY).sort());
  });
});
