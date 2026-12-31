# Step 10 notes: Skills over MCP

Live server: https://learn-mcp-step-10.fozia-dev.workers.dev/mcp (not deployed yet)
Route: Semester edition
Hours: in class: · at home: · total:

> Notes set up with Claude. The practice answers, decisions and reflection are mine.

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
