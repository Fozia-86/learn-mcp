# Step 07 notes: Multi-Tenant MCP Servers and Databases

Live server: https://learn-mcp-step-07.fozia-dev.workers.dev/mcp
Route: Semester edition
Hours: in class 2 (online) · at home 8 to 9 · total 10 to 11

> Notes set up with Claude. The practice answers are mine. I gave my decision and reflection in Roman Urdu, and Claude translated them into English.

## Quick revision

| Term | Meaning | Roman Urdu | In my server |
| :--- | :--- | :--- | :--- |
| **Tenant** | A customer company. One server serves many | Building ka ek flat | an organization in D1 |
| **Tenant context** | Who is calling, for which company, with which role | Guard ki list se har dafa check | `src/tenant.ts` |
| **Tenant router** | Picks the right database for a company | Receptionist aur VIP list | `src/router.ts` and the `tenants` table |
| **Shared tier** | Many companies in the same tables, kept apart by row-level security | Aam building | Neon branch `step-07` |
| **Dedicated tier** | One company in a database of its own | Apna building | Mega Mart's Neon project |
| **Tenant-scoped key** | A name that starts with the company | Parchi par school ka naam | `org:<orgId>:settings` |
| **Cross-tenant test** | Acts as one company and tries to reach another. It passes when the attack fails | Inspector | `test/tenancy/` |

## What I built and how to run it

- **One company per token.** The user picks a company when connecting. Membership and role are read from D1 on every request, so a removed person gets 403 on the next call.
- **A router.** A company in the `tenants` table goes to its own database. A company that is not in the table is shared. If a dedicated database can't be reached, the call fails and never falls back to the shared one.
- **Company tools:** `list_my_companies`, `get_company_settings`, `update_company_settings`, `invite_member`, `remove_member`. Only admins can change things.
- **Settings** are in Neon, with a copy in Workers KV for at most 5 minutes.
- **Company sign-in (SSO)** is linked to one company. The full explanation is in `TENANCY.md`.

| Command | What it does |
| :--- | :--- |
| `npm test` | Runs all the tests, with the cross-tenant suite |
| `npm run db:migrate:all` | Applies new migrations to every company database |
| `npm run db:tenant` | Gives a company its own database in the `tenants` table |

## My decisions

- **I did the company sign-in with Entra on the live server, although it was optional.** I wanted to see how someone works as a member of an organization: how the login happens, and how a person gets in.

## Practice

Practice: 1 D, 2 B, 3 D, 4 C, 5 D, 6 D, 7 D, 8 B, 9 C, 10 B, 11 D, 12 C, 13 B, 14 A, 15 A

14 of 15 right. I missed 1: a database of its own keeps the data apart, but only a deployment of its own can wait for a new version. Claude told me the case in Roman Urdu with an everyday story before each question, and gave me hints on 2, 4, 11 and 14.

## Reflection

- What I learned: I have started to understand how this work is done. Neon, D1 and KV confused me at first. Now I know that Neon is the original register, and that D1 holds the people and the company names.
- What was hard, and how I got past it: I couldn't read a case study: how to read it, what to look for, what the problem is and what the constraints are. Claude explained the concepts with easy examples in Roman Urdu, and after practising I understood.
- What I will learn next on my own: To practise more at understanding statements in English.
