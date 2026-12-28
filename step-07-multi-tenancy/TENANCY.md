# Tenancy decision record

How this server keeps Stockroom's customer companies (tenants) apart, and why. Written before the code, in instruction 2 of step 07.

- **Status:** decided 27 December 2026. The build is instructions 3 to 7.
- **The need:** many small distributors on one shared plan, and one large retailer that insists on its own database and its own sign-in. One deployment serves them all.

## The three models

| | Shared schema + RLS (pool) | Schema per tenant (bridge) | Database or Neon project per tenant (silo) |
| --- | --- | --- | --- |
| **What it is** | One set of tables. Every row has `org_id` | One database, one named set of tables per company | A separate database per company |
| **Isolation** | Row-level security checks every row, even when a query forgets its filter | Depends on the connection pointing at the right schema | Strongest. Depends on the connection opening the right database |
| **Cost per company** | A few rows | A set of tables | A database, usually with its own compute. Neon scales an idle one to zero |
| **Migrations** | Once | Once per company | Once per database |
| **Noisy neighbours** | One company's heavy queries can slow the rest. Needs limits per company | The same, because the compute is shared | Very low when each database has its own compute |
| **Backups and restore** | A restore moves every company back in time. One company's data is exported through RLS | Restoring one company alone is hard | One company can be restored alone |
| **Compliance** | Hard when a contract asks for separate storage or a certain country | Little better, because it is still one database | Can sit in its own region, with its own contract terms |

## Decision

1. **Most companies: shared schema with RLS.** It costs least, needs one migration, and the database itself refuses another company's rows (migration `0006`, step 06).
2. **Enterprise tier: a dedicated Neon database,** with the same numbered migrations and the same RLS. Used only for a reason we can write down: a contract, a required country, a size that slows the others, or its own backup schedule.
3. **Not schema per tenant.** It adds a migration for every company and still shares the compute. Neon's guide doesn't recommend it for SaaS either.

**Where we differ from Neon's guide.** Neon recommends a project per customer. We start with shared tables, because our customers are many and small, one migration keeps all of them in step, and RLS is already forced and tested. We accept the price: noisy neighbours, and no restore for one company alone.

**Rules that hold for both tiers**

- The company comes only from the verified token. No tool takes a company or user ID.
- Tools never know which tier they use. Only the tenant router does.
- If a company's own database can't be found or reached, the call fails. It never falls back to the shared database.

**How the router finds the database (instruction 4).** A `tenants` table names each company's tier and its Hyperdrive binding. One Worker holds several bindings, one per database, so it is still one deployment. Each database password stays inside its Hyperdrive config. The price: a new enterprise customer needs a new binding, so a config change and a deploy.

**The large retailer's own sign-in (instruction 6).** Its identity provider is linked to its organization in Better Auth, so its staff land in that company as members. Roles come from our own member table, never from the identity provider. Until instruction 6 is built for it, this part of the need stays open.

**Migrations across databases (instruction 4).** Each file runs in one transaction, so a failed file changes nothing in that database. The script reports every database, and we deploy new code only when all of them have every migration. Running it again applies only what is missing.

**Noisy neighbours.** Until limits per company exist (rate limits come in step 11), the shared tier has only page sizes and a 10-second limit on each query.

## Where this server touches company data today

| Place | File | How the company gets there now | Plan |
| --- | --- | --- | --- |
| Token check | `src/index.ts` | `org_id` claim, then membership and role from D1 on every request | Move into the tenant module, and add `tier` (instruction 3) |
| Company choice at connect | `src/auth.ts` | The sign-in picks one company for the user | A page where a user with two companies picks one (instruction 3) |
| Order tools: `list_orders`, `get_sales_summary`, `create_order` | `src/orders.ts` | `forTenant(who, ...)`, and `org_id = $1` in every query | Take the tenant context; the router picks the database (instructions 3 and 4) |
| Sales tools: `describe_schema`, `answer_business_question`, `compare_designs` | `src/sales.ts` | The same | The same |
| `list_company_members` (admins) | `src/index.ts` | D1, filtered by `who.orgId`. **D1 has no RLS**, so the filter is the only lock | Take the tenant context, and test it across companies (instruction 7) |
| Database door | `src/tenant.ts`, `src/db.ts` | One Hyperdrive, company set for one transaction | The router chooses the Hyperdrive (instruction 4) |
| Scripts: migrate, seed, connector password | `scripts/` | One database at a time, from an owner file | A script that migrates every tenant database (instruction 4) |
| Logs | `src/sales.ts`, `src/db.ts` | Tool errors name the company. Connection errors don't | Name company, user and request ID, never rows or tokens (instruction 3) |
| Workers KV | none yet | | Settings cache under `org:<orgId>:settings`, only through `tenantKey()` (instruction 5) |
| Resources and prompts | none since step 05 | | Any new one gets the same tenant context (instruction 3) |
| Background work | none yet | | `TenantEnvelope`, re-checked when the work runs (type in instruction 3, used from step 12) |

## Test results

To be filled in by instruction 7, when `test/tenancy/` runs with one shared and one dedicated company. It passes only if every one of these attempts fails:

- reading another company's order by a guessed ID, or its members, resources or KV entries
- a query with its `WHERE` clause removed
- choosing a company the user doesn't belong to
- any call after the user is removed, or an admin tool after a demotion
- a call for a company whose own database can't be reached

## Sources

- [Neon: multitenancy](https://neon.com/docs/guides/multitenancy)
- [19.7 Shared tables, or a database per company?](https://agentfactory.panaversity.org/building-ai-workers/business-data-and-retrieval/three-ways-to-keep-data-apart/)
- [18.9 How does one connector serve many companies?](https://agentfactory.panaversity.org/building-ai-workers/securing-connectors/what-a-tenant-is/)
