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

**The large retailer's own sign-in (instruction 6).** Its identity provider is linked to its organization in Better Auth, so its staff land in that company as members. Roles come from our own member table, never from the identity provider. See "Company sign-in" below.

**Migrations across databases (instruction 4).** Each file runs in one transaction, so a failed file changes nothing in that database. The script reports every database, and we deploy new code only when all of them have every migration. Running it again applies only what is missing.

**Noisy neighbours.** Until limits per company exist (rate limits come in step 11), the shared tier has only page sizes and a 10-second limit on each query.

## Known limits of invitations and settings (instruction 5)

- **The server sends no email.** `invite_member` gives the admin a link to pass on themselves.
- **Only a verified email can accept.** Without email, the server can't verify an address by itself, so today the operator marks a person's address as verified in D1, after checking that it is theirs. A real client needs an email service first.
- **A new person needs an account first.** `/invitations` can only sign in. Someone with no account here connects the server once to make one, and then accepts.
- **A removed person who signs in with company sign-in (SSO) joins again as a member,** because the identity provider still vouches for them. Remove them there too.
- **Settings have a copy in Workers KV,** which every company shares, also a dedicated one. It holds no sales. If a contract forbids even that, switch the copy off for that company.
- **A change to the settings can take about a minute to show everywhere,** because KV is not instant. Roles and membership are never cached.

## Company sign-in (SSO, instruction 6)

**How it works.** A company's admin links their identity provider (OIDC) on `/sso-setup`. The provider is saved with that company's ID and email domain. Staff who sign in through it land in that company as `member`.

**What changed since step 4.** The link between a provider and a company was already built in step 4. There, every sign-in had one company, picked by the server. Now a person can be in several, so the linked company is only where the sign-in *starts*, and `/select-company` lets them pick another one they belong to. In step 7 the company also decides the database: Mega Mart's staff reach Mega Mart's own Neon database.

**Someone in two companies** makes one connection for each. Each connection's token holds one company, and their role is read for that company, so they can be a member in one and an admin in the other.

**Limits**

- An older password account with the same email is not taken over: the company sign-in is refused ("account not linked"), because that email was never verified. The operator has to sort out the old account first.
- Domain verification is off, because a test tenant can't add DNS records. Two companies could then claim the same email domain. Turn it on before a real client uses this.
- A member can still sign in with a password if they have one. The server doesn't force company sign-in.

## Where this server touches company data today

| Place | File | How the company gets there now | Plan |
| --- | --- | --- | --- |
| Token check | `src/index.ts` | `org_id` claim, then membership and role from D1 on every request | Move into the tenant module, and add `tier` (instruction 3) |
| Company choice at connect | `src/auth.ts` | The sign-in picks one company for the user | A page where a user with two companies picks one (instruction 3) |
| Order tools: `list_orders`, `get_sales_summary`, `create_order` | `src/orders.ts` | `forTenant(who, ...)`, and `org_id = $1` in every query | Take the tenant context; the router picks the database (instructions 3 and 4) |
| Draft orders | `src/user-state.ts`, `src/drafts.ts` | One Durable Object for each user in each company, named `org:<orgId>:user:<userId>` by `tenantObjectName()`. Only `userState(who)` opens one, and no tool takes a name or an ID. `submit_draft` writes through `forTenant(who, ...)` | Built in step 11 |
| Sales tools: `describe_schema`, `answer_business_question`, `compare_designs` | `src/sales.ts` | The same | The same |
| Company tools: members, invitations, `list_my_companies` | `src/company.ts` | D1, filtered by `who.orgId` or `who.userId`. **D1 has no RLS**, so the filter is the only lock | Tested across companies in `test/tenancy/` |
| Company settings | `src/settings.ts` | The company's own Neon database, with RLS | Built in instruction 5 |
| Company playbook | `src/playbook.ts` | `forTenant(who, ...)`, with RLS on `company_playbook`. Only an admin can change it | Built in step 10 |
| Skills | `src/skills.ts` | The list, the entry and the text are made for each request from `who`. The address `skill://company-playbook/SKILL.md` names no company. Answers are `private` | Built in step 10 |
| Database door | `src/tenant.ts`, `src/db.ts` | One Hyperdrive, company set for one transaction | The router chooses the Hyperdrive (instruction 4) |
| Scripts: migrate, seed, connector password | `scripts/` | One database at a time, from an owner file | A script that migrates every tenant database (instruction 4) |
| Logs | `src/sales.ts`, `src/db.ts` | Tool errors name the company. Connection errors don't | Name company, user and request ID, never rows or tokens (instruction 3) |
| Workers KV | `src/settings.ts` | A copy of the settings for 5 minutes at most, under `org:<orgId>:settings`, only through `tenantKey()` | Built in instruction 5 |
| Resources and prompts | widgets (step 09, no company data) and skills (step 10) | | Any new one gets the same tenant context (instruction 3) |
| Background work | none yet | | `TenantEnvelope`, re-checked when the work runs (type in instruction 3, used from step 12) |

## Test results

`test/tenancy/cross-tenant.test.ts` (instruction 7), run by `npm test`: one shared company and one dedicated company attack each other, so every attack runs in both directions. A test passes only when the attack fails. On 28 December 2026: 25 of 25 passed, and 208 of 208 in the whole suite.

| Attack | What stopped it |
| --- | --- |
| Every reading tool, looking for the other company's names or emails | The company from the token, in every query |
| A guessed order number (`list_orders` with `orderId`) | Same answer as for a number that nobody has |
| The other company's bookmark (cursor) | A cursor holds a date and a number, never a company |
| An order for the other company's customer or product | "No customer is called...", as for any unknown name |
| Removing the other company's admin, or inviting them to find out who they are | Same answers as for a stranger's email |
| Changing settings, and KV keys with tricks in them | `tenantKey()`: every key starts with `org:<orgId>:` |
| Queries with their company filter taken out, inside the other company's own database | Row-level security |
| Naming the other company in a tool's arguments | No tool reads a company or a user from its input |
| Guessed resources and prompts | The server has none. Adding one fails the suite until it has its own attack |
| Switching company: the picker's call, a changed session, a changed token | 403, 403 and 401 |
| Old token, refreshed token and new connection after a removal | Membership is read on every request: 403 for all tools |

To check that the suite can fail, four mistakes were planted one at a time: row-level security off on `orders`, a KV key without the company, a member lookup in every company, and no membership check. Each one was caught.

Tested in other files: a demoted admin (`test/tenant-context.test.ts`), and a company whose own database can't be reached (`test/router.test.ts`).

**Not tested:** Neon's or Cloudflare's own faults.

**On the live server (28 December 2026)**

| Tried in Claude or ChatGPT | Answer |
| --- | --- |
| Shared company asks for Mega Mart's order 2001 | No order found |
| Mega Mart asks for the shared company's order 2005 | No order found |
| One person in both companies picks Mega Mart when connecting | Sees order 2001, as a member |
| The same person changes Mega Mart's settings | 403 Forbidden |
| The same person connects again and picks their own company | Order 2001 is not found again |
| A staff member signs in with company sign-in (Entra) | Lands in the linked company as a member, and the staff list gives 403 |
