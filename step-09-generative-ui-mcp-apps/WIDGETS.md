# Widget plan

Written in instruction 2 of step 09, before the code. Stockroom's customers find long text tables hard to read in a chat, so three tools get a real screen in Claude and ChatGPT.

## Which work gets a screen?

A screen is for work a person looks through or acts on. A question with one answer stays text.

| Widget | Tool that opens it | The person wants to | Why a screen |
| --- | --- | --- | --- |
| OrdersTable | `list_orders` | look through many orders | sorting and paging without a new request |
| SalesChart | `get_sales_summary` | compare months, products or customers | a shape is faster to read than numbers |
| OrderForm | `open_order_form` (new, read-only) | record an order | picking from lists prevents spelling mistakes |

These stay text: `search_sales_policy` (one cited rule), `find_products`, the company tools and the rest.

## How a screen opens

1. The model calls the tool. The tool returns data and a short text, as before.
2. The tool's `_meta.ui.resourceUri` points to a page, such as `ui://stockroom/orders-table.html`.
3. The AI app reads that page from the server, opens it in a sandbox and passes it the tool's result.

## How a screen asks for more

The page never talks to the server itself. It asks the AI app to call a tool, with the signed-in person's token.

| In the page | Tool it asks for |
| --- | --- |
| Next page in OrdersTable | `list_orders` with the cursor |
| Another grouping in SalesChart | `get_sales_summary` |
| Save in OrderForm | `create_order` |

Sorting the rows already on the screen needs no call.

## How the pages are built

- React 19 and `@modelcontextprotocol/ext-apps` 2.2, which works with MCP SDK v2. Only its standard API: nothing for Claude alone or ChatGPT alone.
- Each widget is built by Vite into **one HTML file** with its script and styles inside, because the sandbox blocks files from other addresses.
- `npm run build:widgets` makes the files, and runs by itself before `dev`, `test` and `deploy`.

## Rules for every widget

- **Company:** a page holds no data of its own and never sends a company ID. Every tool it calls checks the company again, on every call.
- **Text fallback:** the tool's text answer stays complete, for apps that show no screens.
- **No promise of a screen:** the model can't tell whether the app shows the page, so its own answer is complete without it and never says "the table above".
- **Untrusted names:** customer and product names are shown as text by React, never as HTML.
- **States:** loading, empty, error and full, each with its own message.
- **Look:** the AI app's colours and fonts, light and dark. Never colour alone to give a meaning, and everything works with a keyboard.
- **Size:** at most 50 orders or 50 groups in one result.
- **Saving:** the Save button is off while a save is running, so one press makes one order.

## Which prompt opens which widget

The model reads the tool descriptions and picks. These prompts test the choice:

| Prompt | Should open | Why |
| --- | --- | --- |
| Show me the latest orders of Rabia Cafe | OrdersTable | single orders to look through |
| How did our sales go month by month? | SalesChart | groups to compare |
| Who are our top customers? | SalesChart | groups to compare |
| I want to add a new order | OrderForm | details are missing, so the person picks them |
| Record an order for Rabia Cafe: 3 Honey 500g | no widget, `create_order` | every detail is already there |
| What discount does a new shop get? | no widget, `search_sales_policy` | one rule, so text is enough |

A wrong choice is mended in the description, not in the prompt: the person shouldn't have to learn our tools' names.

## Fozia's decisions

- **The table shows 10 orders, with a Next button.** Orders stay easy to read and to find, and the screen doesn't get messy.
- **The form shows a summary first, then saves.** The person can see whether something was missed, and no tool can delete a wrong order.
