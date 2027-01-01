# Step 09 notes: Generative UI with MCP Apps

Live server: https://learn-mcp-step-09.fozia-dev.workers.dev/mcp
Route: Semester edition
Hours: in class: 2 (online) · at home: more than 8 · total: more than 10

> Notes set up with Claude. The practice answers, decisions and reflection are mine.

## Quick revision

| # | Term | Meaning | Roman Urdu | Example |
| :--- | :--- | :--- | :--- | :--- |
| 1 | **MCP App (widget)** | A page that a tool opens inside the chat | Chat ke andar khulne wali screen | Table, chart, form |
| 2 | **`ui://` page** | The page's address on the MCP server | Screen ka pata | `ui://stockroom/orders-table.html` |
| 3 | **Pointer** | A tool's `_meta.ui.resourceUri`, which says which page to open | Tool par laga ishara: "yeh screen kholo" | `list_orders` points to the table |
| 4 | **Sandbox** | A closed box: the page can't reach the network or the chat | Band kamra | The page can't call the server itself |
| 5 | **Tool call from the page** | The page asks the AI app, and the app calls the tool with the user's token | Page Claude se kehta hai, Claude server ko | Save calls `create_order` |
| 6 | **Text fallback** | The tool's text answer, for an app that shows no screens | Screen na ho to likha hua jawab | Orders as a list |
| 7 | **Build** | Turns the code into one finished page | Naap aur design se sila hua suit | `npm run build:widgets` makes `dist` |
| 8 | **One HTML file** | Script and styles are inside the page, because the sandbox blocks other files | Tiffin box: sab kuch andar | About 455 KB for each page |
| 9 | **Read-only tool** | It shows, and never saves | Sirf dikhata hai | `open_order_form` |
| 10 | **Price from the server** | The page sends names and quantities, never a price | Cashier apni price list dekhta hai | `create_order` reads the price itself |
| 11 | **Save once** | The button is off while saving | Pehle click ke baad button band | Two clicks, one order |
| 12 | **Description** | The model reads it to choose a tool | Hospital ke darwaze ka board | Look = table, compare = chart, write = form |
| 13 | **Code and data** | Code is changed by a deploy. Data is written to the database and needs none | Deploy = dukan ki marammat, data = register mein likhna | A new colour needs a deploy, a new order doesn't |
| 14 | **Portability** | Built once with the open standard, it runs in every app that supports it | Aik charger, kai phone | The same table in Claude and ChatGPT |
| 15 | **Model context** | A note from the page to the AI | Page ki chit AI ke naam | "Order 2008 is saved. Don't record it again." |

**Easy to mix up:** old orders to look at are the register (table), a new order to write is the empty slip (form), and comparing is the chart.

## The cycle of every step

| Part | What happens | Dukan ki misaal |
| :--- | :--- | :--- |
| **1. Set up** | Copy the last step | Dukan ki copy |
| | D1: who may sign in | Chowkidar |
| | KV: quick settings | Counter par chipki parchi |
| | Neon branch: the business data | Register ki photocopy |
| | Connector password | Cashier ki chaabi |
| | Hyperdrive: a fast way to Neon | Sarak |
| | `.dev.vars`, tests, commit | Shuru karne se pehle check |
| **2. New work** | The step's own instructions | Naya kaam |
| **3. Finish** | Deploy, try in Claude and ChatGPT, notes, practice, tag, form | Dukan kholna |

## How to read a command

Ask three things: who does it, what does it do, and to what?

| Command | Who | What | To what |
| :--- | :--- | :--- | :--- |
| `npm run build:widgets` | Our project's script | Build | The screens |
| `npm test` | Our project's script | Build, then run every test | Everything |
| `npx vitest run test/widgets.test.ts` | The test tool | Run once | One file, without a build |
| `npm run deploy` | Our project's script | Build, then publish | The Worker |
| `npx cf d1 create` | Cloudflare | Make | A sign-in database |
| `npm run db:seed` | Our project's script | Fill with sample sales | One company |

**When a test fails:** read from the bottom. `FAIL` names the file, and the error gives the reason. `ENOENT` means a file is missing (I forgot the build), and `timed out` is often a slow connection. Run only that file again, and the full test before a deploy.

## What I built and how to run it

| Widget | Opened by | What it does |
| :--- | :--- | :--- |
| **OrdersTable** | `list_orders` | 10 orders at a time, sorting, Back and Next |
| **SalesChart** | `get_sales_summary` | Bars by month, product or customer |
| **OrderForm** | `open_order_form` (new) | Pick, check a summary, then save with `create_order` |

- **Tenant isolation:** a page holds no data and never sends a company ID. The server checks the company and the membership again on every call, also when a page asks.
- The plan and the prompts that test the choice of widget are in `WIDGETS.md`.

## Portability checklist

| Check | Claude (web) | Claude Desktop | ChatGPT |
| :--- | :--- | :--- | :--- |
| Table, chart and form open | Yes | The table didn't open: its text answer came instead | Yes |
| Light and dark look right | Yes, both | Not tested | Dark yes, light not tested |
| Next in the table loads more | Yes | Not tested | Yes |
| Month, Product, Customer in the chart | Yes | Not tested | Yes |
| Save in the form makes one order | Yes, also when pressed twice | Not tested | Yes |
| Nothing found gives a clear message | Yes, "No orders match" | Not tested | Yes, "no sales data" |

What was different between the apps:

- **The page's note to the AI:** after a save, the form tells the AI that the order exists. ChatGPT shows this note in a tab that the user can open. In Claude it wasn't visible in the chat, but Claude knew about the order.
- **No table in the Claude Desktop app, where I tried it:** the tool ran, but only its text answer showed (`claude-desktop.png`), and Claude still said "the table above". I had the tool descriptions changed: Claude now has to write an answer that is complete without the screen, and it now writes out the five newest orders (`claude-6.png`).
- **An app remembers old tool descriptions:** after the deploy, Claude still used the old one until I disconnected the connector and connected it again.
- **An old connector can answer instead:** with the step 07 connector still on, ChatGPT used that server and drew its own table. I disconnected the old ones before testing.

**Tenant isolation, live:** Karachi Mart, a new company in ChatGPT, saw no orders while my company had 112 (`chatgpt-2.png`). Order 2008 belongs to Karachi Mart, and when I asked for it in Claude, there was no such order in my company (`claude-5.png`).

| Screenshot | Shows |
| :--- | :--- |
| `claude.png`, `claude-2.png` | The table and the chart in Claude |
| `claude-3.png`, `claude-4.png` | An order saved with the form, and the day's two orders |
| `claude-5.png` | Another company's order isn't found, in light mode |
| `claude-6.png` | The table, and an answer that is complete without it |
| `claude-desktop.png` | The text answer, where no table opens |
| `chatgpt.png`, `chatgpt-3.png`, `chatgpt-4.png` | The table, the chart, and the saved order with its note |
| `chatgpt-2.png` | A new company sees no data |

## My decisions

**Ten orders on one page, with a Next button.** With 80 orders on one page the table would be long. With 10 on a page, an order is easy to find and the page is not a mess. The downside is that Next takes a little time, because the page has to get the next orders from the server.

## Practice

Practice: 1 B, 2 C, 3 D, 4 C, 5 C, 6 D, 7 D, 8 C, 9 A, 10 D, 11 B, 12 C, 13 B, 14 C, 15 C

## Reflection

- What I learned: About widgets. When Claude brings our data, it doesn't have to be only text: we can build a widget that shows a table, a chart or a summary.
- What was hard, and how I got past it: It took me time to understand the word "page". It became clear at the end, in the 15 practice questions: the page is the widget.
- What I will learn next on my own: In the questions, all the concepts get mixed up for me, so I will practise this part more.
