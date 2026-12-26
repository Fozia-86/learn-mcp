# Step 06 notes: Production Data Tools on Neon

Live server: https://learn-mcp-step-06.fozia-dev.workers.dev/mcp
Route: Semester edition
Hours: in class 0 · at home about 8 · total about 8

> Notes set up with Claude. The practice answers are mine. I gave my reflection in Roman Urdu, and Claude translated it into English.

## Quick revision

| Term | Meaning | Roman Urdu | In my server |
| :--- | :--- | :--- | :--- |
| **Connection pool** | A few open connections that many calls share | Rickshaw stand | Hyperdrive, with its query cache off |
| **Least-privilege role** | A database user with only the rights it needs | Cashier, not owner | `sales_connector` |
| **Cursor** | Where the last page ended, so the next one starts there | Bookmark | `nextCursor` in `list_orders` |
| **Transaction** | All of it is saved, or none of it | Message not sent until "send" | `create_order` |
| **Row-level security** | The database itself hides other companies' rows | Hotel lock | migration `0006` |
| **`app.tenant_id`** | The company set for one transaction | Parchi (slip) | set by `forTenant` |
| **Fail closed** | A mistake shows nothing, not somebody else's data | Parchi khali, to 0 rows | a query with no company set |

## What I built and how to run it

- **Hyperdrive** keeps connections to Neon open and lends them to the Worker. Its query cache is off, so no company can get another's saved answer.
- **`sales_connector`** is the only role the Worker uses. It can read and write business rows. It can't bypass row-level security, change a table or empty one with `TRUNCATE`. The owner's connection string is only for the migration and seed scripts.
- **`list_orders`** returns one page at a time with a cursor. **`get_sales_summary`** returns totals.
- **`create_order`** saves the order and its lines in one transaction. The price is copied from `products`, so it never comes from the model.
- **Row-level security** is forced on all 10 tables that hold a company's rows.
- **`forTenant`** (`src/tenant.ts`) is the only way a tool reaches Neon: open a transaction, set the company from the sign-in token, run the queries, commit.

| Command | What it does |
| :--- | :--- |
| `npm test` | Runs all the tests on its own Neon branch |
| `npm run db:migrate` | Applies new migrations to the dev branch |
| `npm run plant-bug 1` (or 2, 3) | Puts one bug in, runs both checks, takes it out |

## Which check catches which bug

Two locks keep the companies apart: the policy in the database, and `WHERE org_id = $1` in every query. Each lock has its own check.

- **Data matrix** (`test/data-matrix.test.ts`): acts as one company and tries every table and every tool against another company.
- **Query check** (`test/query-check.test.ts`): runs the same tools as a role that bypasses row-level security, on a test database. Only the queries' own filters are left to keep the companies apart.

| Planted bug | Data matrix | Query check | Why |
| :--- | :--- | :--- | :--- |
| 1. A policy with `WITH CHECK (true)` | **Caught** | Not seen | The database lock is broken, so one company could write another's rows. The queries are fine |
| 2. A query outside `forTenant` | **Caught** | **Caught** | No company was set, so the tool saw 0 rows and gave a wrong answer. Nothing leaked |
| 3. A query with no `org_id` in its `WHERE` | Not seen | **Caught** | Row-level security still hides the other rows, so nothing looks wrong until that lock is taken off |

## My decisions

- **Claude asks before it writes.** In my first test, Claude recorded an order without asking me. I changed the connector's setting so that `create_order` needs my approval each time.

## Practice

Practice: 1 B, 2 C, 3 A, 4 D, 5 B, 6 A, 7 D, 8 C, 9 C, 10 B, 11 A, 12 D, 13 D, 14 B, 15 C

Score: 15 of 15, answered with Claude explaining the concept before each question. I was unsure on 2 and 13 and asked for a second explanation first.

## Reflection

- What I learned: New terms, and how a tool's permissions work. I understood the cursor and some of its code: we set 20 rows for one page, and then it gives the next page. `WITH CHECK` decides what we may put in. The data matrix tests that. `FORCE` makes the rules the same for the owner too. The query check finds even a hidden bug.
- What was hard, and how I got past it: The security part is still not fully clear to me. When I learn a concept in Roman Urdu I understand it, but understanding the statements in English is hard.
- What I will learn next on my own: To understand statements in English, because the Claude exam and the bootcamp exam are both in English.
