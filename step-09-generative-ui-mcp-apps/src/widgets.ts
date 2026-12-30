// The ui:// pages. scripts/build-widgets.ts makes each one, and the Worker carries it as
// text. A page holds no company's data: it is the same empty page for everybody, and the
// AI app fills it with the result of the tool that opened it.
import { registerAppResource, RESOURCE_MIME_TYPE } from "@modelcontextprotocol/ext-apps/server";
import type { McpServer } from "@modelcontextprotocol/server";
import ordersTable from "../widgets/dist/orders-table/index.html?raw";

export const ORDERS_TABLE = "ui://stockroom/orders-table.html";

const PAGES = [{ uri: ORDERS_TABLE, name: "Orders table", description: "Shows the orders that list_orders found", html: ordersTable }];

export function registerWidgets(server: McpServer): void {
  for (const { uri, name, description, html } of PAGES) {
    registerAppResource(server, name, uri, { description }, async () => ({
      contents: [{ uri, mimeType: RESOURCE_MIME_TYPE, text: html }],
    }));
  }
}
