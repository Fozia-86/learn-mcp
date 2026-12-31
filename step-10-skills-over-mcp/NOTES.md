# Step 10 notes: Skills over MCP

Live server: https://learn-mcp-step-10.fozia-dev.workers.dev/mcp
Route: Semester edition
Hours: in class: · at home: · total:
Defence video:

> Notes set up with Claude. The practice answers, decisions and reflection are mine.

## Quick revision

| # | Term | Meaning | Roman Urdu | Example |
| :--- | :--- | :--- | :--- | :--- |
| 1 | **Tool** | What the AI can do | Machine | `get_sales_summary` |
| 2 | **Tool description** | Tells the AI what a tool does, and any rule for every call | Machine par laga sticker | "Ask them to confirm before you call this" |
| 3 | **Skill** | Tells the AI how to do a job with several tools, in order | Recipe card | `monthly-sales-review` |
| 4 | **Role check** | Code on the server that refuses | Guard | A member who changes the playbook gets a 403 |
| 5 | **Skills over MCP** | The server sends its skills with its tools, and nobody installs anything | Machine ke saath card bhi mila | `skills/list`, `skills/get`, `resources/read` |
| 6 | **Shared skill** | The same text for every company, with no company's data | Sab ka aik card | `monthly-sales-review` |
| 7 | **Company skill** | Built on each request from that company's row in Neon | Har dukan ka apna card | `company-playbook` |
| 8 | **Digest (SHA-256)** | A file's fingerprint: change one letter and it changes | Seal | How an app sees that a skill changed |
| 9 | **`private` cache** | No shared cache may give this answer to someone else | Sirf aap ka lifafa | Each company's list of skills |
| 10 | **Quoted data** | An admin's words are shown as information, never as orders | Yeh khabar hai, hukm nahi | Product terms in quotation marks |
| 11 | **Migration** | Adds a new table to every database | Register mein naya safha | `0011_company_playbook.sql` |
| 12 | **Code or data** | Code needs a deploy. Data doesn't | Deewar ke liye mistri, register ke liye qalam | `SKILL.md` needs a deploy, a new target doesn't |

**Easy to mix up:** the sticker and the card only *tell*. The guard *stops*.

## The pattern of a standard skill

A skill is a **folder** with one main file, `SKILL.md`. Only `name` and `description` are required.

| # | Part | Required? | What it holds | Roman Urdu | Example |
| :--- | :--- | :--- | :--- | :--- | :--- |
| 1 | **Folder** | Yes | One folder for one job, with the same name as the skill | Aik kaam ka aik folder | `monthly-sales-review/` |
| 2 | **`SKILL.md`** | Yes | The main file: header at the top, steps below | Malik ka card | `monthly-sales-review/SKILL.md` |
| 3 | **`name`** (header) | Yes | Lowercase letters, digits and hyphens | Card ka naam | `monthly-sales-review` |
| 4 | **`description`** (header) | Yes | What it does **and when to use it**. The model reads this to choose the skill | Kya karta hai, aur kab kholna hai | "Prepares the monthly sales review. Use when someone asks how the month went." |
| 5 | **Body** | In practice, yes | The steps, in order, in plain words | Kaam ke qadam | "1. Get the totals. 2. Look at the orders." |
| 6 | **`references/`** | Optional | Long documents, read only when a step needs them | Lambi tafseel alag file mein | `references/report-format.md` |
| 7 | **`scripts/`** | Optional | Code the agent runs | Chalne wala code | `scripts/check.ts` |
| 8 | **`assets/`** | Optional | Templates and data files | Khali form, namoona | `assets/template.md` |

The smallest complete skill:

```markdown
---
name: monthly-sales-review
description: Prepares the monthly sales review. Use when someone asks how the month went.
---

1. Get the month's totals.
2. Look at the orders behind them.
3. Write a short summary with one recommendation.
```

**When each part is read:** name and description always, the body when the job comes up, the other files only when a step needs them.

## What I built and how to run it

| Piece | What it does | File |
| :--- | :--- | :--- |
| **monthly-sales-review** | A shared skill: settings, totals, orders, then a short review | `src/skills/monthly-sales-review/SKILL.md` |
| **company-playbook** | Each company's own target, product terms and sign-off steps, as a skill | `src/playbook.ts` |
| **update_company_playbook** | Admins change their playbook. Members get a 403 | `src/playbook.ts` |
| Serving both | Decides which skills a caller sees, and that answers are `private` | `src/skills.ts` |

- Run the tests with `npm test`, and deploy with `npm run deploy`. The plan, and which text went into a description or a skill, are in `SKILLS.md`.
- **Tenant isolation:** the company comes only from the sign-in token. The playbook's address is the same for everyone and names no company, and row-level security guards the table. The tests try to reach another company's playbook through `skills/list`, `skills/get` and `resources/read`.

## Tested in the apps (31 December 2026)

| Check | Claude (web) | ChatGPT |
| :--- | :--- | :--- |
| The shared skill loads by itself | Yes, it is named above the answer | Not tested yet |
| The company playbook loads | Yes, after a reconnect | Not tested yet |
| The app asked before it loaded a skill | | Not tested yet |

**Two companies, the same question, the same server:**

| | My company | Mega Mart |
| :--- | :--- | :--- |
| Before it had a playbook | | No target found (`claude-4.png`) |
| Monthly target in the November review | 110,000, not reached (`claude-3.png`) | 105,000, not reached (`claude-7.png`) |
| Who approves a 20% discount | Fozia | An admin |

What I noticed:

- **An app remembers the old list of skills.** Right after I saved the playbook, a new chat still loaded only the shared skill. After I disconnected and connected again, it loaded both.
- **Three charts became one.** The skill called `get_sales_summary` three times, and every call opened a chart. I asked for one chart, because it already has buttons. The skill now gets the best products and customers from a tool without a chart.

**Client support on 31 December 2026:** Skills over MCP is in beta. Anthropic's [changelog](https://claude.com/changelog/mcp-servers-now-deliver-skills) says that it works in Claude on the web and in Claude Code, but that the Desktop app doesn't support skills from connectors. In auto mode, Claude can load a skill without asking. The [support matrix](https://modelcontextprotocol.io/extensions/client-matrix) lists ChatGPT as partial.

| Screenshot | Shows |
| :--- | :--- |
| `claude.png`, `claude-2.png`, `claude-3.png` | My company's review with both skills, one chart and the target |
| `claude-4.png` | Mega Mart can't see my target or approver |
| `claude-5.png` | Mega Mart saves its own playbook |
| `claude-6.png`, `claude-7.png` | Mega Mart's review, with its own target |

## My decisions

## Practice

Practice:

## Reflection

- What I learned:
- What was hard, and how I got past it:
- What I will learn next on my own:
