# Step 08 notes: Search by Meaning with pgvector

Live server: https://learn-mcp-step-08.fozia-dev.workers.dev/mcp
Route: Semester edition
Hours:
Defence video:

> Notes set up with Claude. The practice answers, decisions and reflection are mine.

## Quick revision

| Term | Meaning | Roman Urdu | In my server |
| :--- | :--- | :--- | :--- |
| **Passage** | One small piece of a document that can be found and cited | 1 rule = 1 card | `policy_passages`, one row per numbered rule |
| **Embedding** | 1,024 numbers that stand for a text's meaning | Taster ke numbers | made by bge-m3 in `src/embed.ts` |
| **Similarity** | How near two meanings are: 1 is the same | Marks | `1 - (embedding <=> question)` |
| **Threshold** | The lowest similarity that counts as an answer | Pass marks | 0.5 |
| **Abstain** | Say "not covered" instead of guessing | Pata nahi to saaf kehna | `abstained: true` |
| **Citation** | Where the rule is written | Kaun si line | document and line |
| **Question set** | Fixed questions with known answers | Test paper aur answer key | `evals/retrieval.json` |

## What I built and how to run it

- **`search_sales_policy`** finds the three nearest rules of the signed-in company, with document, line and similarity, or abstains.
- **`find_products`** finds products by what they are for.
- **`add_policy_document`** lets an admin add or replace a document in one transaction. A member gets a 403 error.
- **Tenant isolation:** passages and embeddings are under forced row-level security, and Mega Mart has its own database. Tests prove that one company's search never returns another company's passage.

| Command | What it does |
| :--- | :--- |
| `npm test` | Runs all the tests with the test embedder |
| `npm run embed` | Loads a company's policies and embeds them with the real model |
| `npm run eval:retrieval` | Asks the 12 questions with the real model |
| `npm run db:explain` | Shows how Postgres runs a search |

## Retrieval results (real model)

| Found in the top three | Abstained when it should | Threshold |
| :--- | :--- | :--- |
| 9 of 10 | 2 of 2 | 0.5 |

Off-topic questions reached 0.43 at most, and the right rules 0.60 at least, so 0.5 is between them. The one miss is a Mega Mart question about a discount on top of the Eid sale price. The question set also runs in CI on every push, with the test embedder. The full plan and the numbers are in `RETRIEVAL.md`.

## My decisions

## Practice

## Reflection

- What I learned:
- What was hard, and how I got past it:
- What I will learn next on my own:
