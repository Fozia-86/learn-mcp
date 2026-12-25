# Step 05 notes: Relational Databases and Normal Forms with Neon

Live server: https://learn-mcp-step-05.fozia-dev.workers.dev/mcp
Route: Semester edition / On my own / FDE Hackathon   (keep one)
Hours: in class ___ · at home ___ · total ___

> Draft set up with Claude. I will rewrite the parts I need to explain in my own words before I commit. The practice answers and the reflection are mine.

## Quick revision

| Term | Meaning | Roman Urdu | In my server |
| :--- | :--- | :--- | :--- |
| **Table / row / column** | A list / one record / one fact about it | Register / ek entry / ek khana | `customers`: one row per customer |
| **Primary key** | Names exactly one row | CNIC number | `(org_id, customer_id)` |
| **Foreign key** | Points at a row in another table, and refuses a wrong pointer | Doosri table ki taraf ishara | `orders.customer_id` points at `customers` |
| **Composite key** | Two or more columns that name a row together | Raseed number + product | `(org_id, order_id, product_id)` |
| **JOIN** | Puts matching rows of two tables together when reading | Roll number mila kar naam lagana | orders with customer names |
| **GROUP BY** | Makes piles of rows, then counts or adds each pile | Raseedon ki dheriyan | revenue per month |
| **Migration** | A numbered SQL file, applied once and in order | Hazri register mein tick | `db/migrations/0001` to `0004` |
| **Transaction** | All of it happens, or none of it (`BEGIN`, `COMMIT`, `ROLLBACK`) | Pencil, pen, rubber | one per migration |
| **Neon branch** | A separate copy of the database | Photocopy | `step-05`, `step-05-dev` |

## What I built and how to run it

- Neon Postgres holds the business data (sales). D1 holds only sign-in data.
- `src/db.ts` opens one connection for each piece of work with `pg`, logs a dropped connection, and always closes it.
- `npm run db:migrate` applies `db/migrations/*.sql` in order and records them in `schema_migrations`.
- `npm run db:seed -- --org <id>` copies the demo company's sales into my own company.
- `src/sales.ts` has three read-only tools:
  - `describe_schema`: the tables, columns and keys, read from the database itself.
  - `answer_business_question`: ten named questions, each a fixed query. The model picks a name and dates; it never sends SQL.
  - `compare_designs`: one question against the old sheet and the clean tables, with the faults that make them differ.
- The company in every query comes from the sign-in token, never from the model. The queries run in a `READ ONLY` transaction, so Postgres refuses any change.
- I removed the notes tools of steps 2 to 4 and their KV binding. `list_company_members` stays.
- `npm test` makes its own Neon branch, applies every migration from zero, runs the tests and deletes the branch.

## Normalization walkthrough

### The messy sheet: `staging.flat_sales` (176 rows, 110 orders)

| Anomaly | What happens in my sheet |
| :--- | :--- |
| **Update** | Ahmed Traders moved to Multan, but 28 rows say Karachi and 5 say Multan |
| **Insert** | Orange Juice can't be added until somebody orders it (`order_id` can't be empty) |
| **Delete** | Deleting order 1055 also loses Rabia Cafe's email and city, and the price of Honey 500g |

### 1NF: one value per cell

- **Broken by:** `product_name`, `category`, `price` and `quantity` in orders 1012, 1037, 1068 and 1094, such as `Black Tea 500g, Potato Chips`.
- **Fix (`0002`):** one row per product in `staging.sales_1nf`. 176 rows became 180. `price` and `quantity` became real numbers.
- **Key:** `(org_id, order_id, product_name)`, because one order has many products.

### 2NF: every column needs the whole key

- **Broken by:** the date and the customer's details need only the order; the category and today's price need only the product.
- **Fix (`0003`):** `orders_2nf` (110 rows), `products_2nf` (13 rows) and `order_items_2nf` (180 rows). Only the quantity and the sale price need both, so they stay on the order line.

### 3NF: no column describes another non-key column

- **Broken by:** order → customer → name, email, city; and product → category → its name.
- **Fix (`0004`):** `customers` (10) and `categories` (4). An order holds only `customer_id`, and a product only `category_id`.
- **Result:** Ahmed Traders' city is stored once. A move changes one row.

### The copy we keep on purpose

`order_items.unit_price` repeats a price that is also in `products`. It stays because it is a different fact: the price on the day of the sale. Black Tea went from 850 to 950 rupees in July, and the old orders must still say 850.

### The company in every key

Every key starts with `org_id`. When I tried to add an order for `org_other` that pointed at customer 1 of `org_demo`, Postgres refused it: `violates foreign key constraint "orders_org_id_customer_id_fkey"`.

## ER diagram

```mermaid
erDiagram
    customers ||--o{ orders : places
    categories ||--o{ products : groups
    orders ||--|{ order_items : contains
    products ||--o{ order_items : "is sold in"

    customers {
        text org_id PK
        integer customer_id PK
        text name
        text email "unique in a company"
        text city
    }
    categories {
        text org_id PK
        integer category_id PK
        text name "unique in a company"
    }
    products {
        text org_id PK, FK
        integer product_id PK
        integer category_id FK
        text name "unique in a company"
        integer price "today's price"
    }
    orders {
        text org_id PK, FK
        integer order_id PK
        integer customer_id FK
        date order_date
    }
    order_items {
        text org_id PK, FK
        integer order_id PK, FK
        integer product_id PK, FK
        integer quantity
        integer unit_price "price on the day of the sale"
    }
```

## My decisions

- (mine to write: what I chose, changed or refused, and why)

## Practice

Practice:

## Reflection

- What I learned:
- What was hard, and how I got past it:
- What I will learn next on my own:
