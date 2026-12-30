// The ui:// pages. scripts/build-widgets.ts makes each one, and the Worker carries it as
// text. A page holds no company's data: it is the same empty page for everybody, and the
// AI app fills it with the result of the tool that opened it.
import { registerAppResource, RESOURCE_MIME_TYPE } from "@modelcontextprotocol/ext-apps/server";
import type { McpServer } from "@modelcontextprotocol/server";
import orderForm from "../widgets/dist/order-form/index.html?raw";
import ordersTable from "../widgets/dist/orders-table/index.html?raw";
import salesChart from "../widgets/dist/sales-chart/index.html?raw";

export const ORDERS_TABLE = "ui://stockroom/orders-table.html";
export const SALES_CHART = "ui://stockroom/sales-chart.html";
export const ORDER_FORM = "ui://stockroom/order-form.html";

const PAGES = [
  { uri: ORDERS_TABLE, name: "Orders table", description: "Shows the orders that list_orders found", html: ordersTable },
  { uri: SALES_CHART, name: "Sales chart", description: "Shows the totals that get_sales_summary found as bars", html: salesChart },
  { uri: ORDER_FORM, name: "Order form", description: "Lets the user fill in a new order, check it and save it with create_order", html: orderForm },
];

export function registerWidgets(server: McpServer): void {
  for (const { uri, name, description, html } of PAGES) {
    registerAppResource(server, name, uri, { description }, async () => ({
      contents: [{ uri, mimeType: RESOURCE_MIME_TYPE, text: html }],
    }));
  }
}
