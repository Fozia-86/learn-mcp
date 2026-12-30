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
  { uri: ORDERS_TABLE, name: "Orders table", description: "A table of single orders, ten at a time, that the user can sort and page through. Opened by list_orders", html: ordersTable },
  { uri: SALES_CHART, name: "Sales chart", description: "Sales totals as bars, by month, product or customer, with buttons to switch. Opened by get_sales_summary", html: salesChart },
  { uri: ORDER_FORM, name: "Order form", description: "A form to pick a customer, products and quantities, check a summary and save the order. Opened by open_order_form", html: orderForm },
];

export function registerWidgets(server: McpServer): void {
  for (const { uri, name, description, html } of PAGES) {
    registerAppResource(server, name, uri, { description }, async () => ({
      contents: [{ uri, mimeType: RESOURCE_MIME_TYPE, text: html }],
    }));
  }
}
