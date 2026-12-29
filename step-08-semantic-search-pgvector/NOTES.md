# Step 08 notes: Search by Meaning with pgvector

Live server: https://learn-mcp-step-08.fozia-dev.workers.dev/mcp
Route: Semester edition
Hours: in class: online classes, for the concepts · at home: more than 8, for the practice
Defence video:

> Notes set up with Claude. The practice answers, decisions and reflection are mine.

## Quick revision

| # | Term | Meaning | Roman Urdu | Example |
| :--- | :--- | :--- | :--- | :--- |
| 1 | **Search by meaning** | Finds text by what it means, not by its words | Lafz nahi, matlab se dhoondna | "Something to clean plates" finds Dish Soap |
| 2 | **Passage** | One small piece of a document that can be found and cited | Document ka chota tukra | 1 rule = 1 card |
| 3 | **Embedding** | 1,024 numbers that stand for a text's meaning, made by bge-m3 | Matlab ke numbers | Taster ke number |
| 4 | **Same model** | Questions and passages need the same model. A new model means embedding everything again | Sawal aur rules ek hi model se. Model badla to sab dobara embed | Ahmed aur Bilal, do tasters |
| 5 | **Similarity and distance** | High similarity is near. Distance is the other way round: small is near | Zyada marks = qareeb. Kam faasla = qareeb | Exam ke marks, dukan ke km |
| 6 | **Threshold** | The lowest similarity that counts as an answer. It is measured, not guessed | Pass marks, test se naap kar | 0.5 in my server |
| 7 | **Abstain** | Say "not covered" instead of guessing | Rule na mile to saaf "nahi mila" | Free home delivery |
| 8 | **Citation** | Where the rule is written | Rule kahan likha hai | Discount policy, line 3 |
| 9 | **Row-level security** | Each company sees only its own rows | Har company ko sirf apna data | My company 5%, Mega Mart 15% |
| 10 | **Admin only** | Only an admin can change a policy | Policy sirf admin badal sakta hai | Notice board |
| 11 | **Question set** | Fixed questions with known answers | Search ka test paper | 9 of 10 found, 2 of 2 abstained |
| 12 | **CI** | The tests run by themselves on every push | Har push par tests khud chalein | GitHub ka chowkidar |
| 13 | **HNSW index** | Finds near vectors fast. It helps with many thousands of passages | Hazaron rules hon tab kaam aata hai | Kitab ka index |
| 14 | **Text or number?** | Policy text needs a search, exact numbers need a table | Policy = search, stock = table | Stock register |
| 15 | **Hook** | A command that Claude Code runs by itself at a fixed moment | Yeh ho to woh khud chale | Fridge ki light |

**Easy to mix up:** the embedding makes the numbers (teacher paper check karta hai), pgvector keeps and compares them (marks ka register), and the threshold decides (pass marks).

**For exam questions:**

- Read the question first, then the story, then the constraints, and then cross out options. (Pehle sawal, phir kahani, phir shartein, phir options kaatein.)
- Ask which mistake is worse. (Kaun si ghalti zyada khatarnak hai?)
- If nothing is wrong, change nothing. (Masla hai hi nahi to kuch na chhero.)
- "Until 30 June" is up to that day (us din tak). "From 30 June" starts on that day (us din se).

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

- **I kept the question that my search misses.** The test finds 9 of 10 right rules. I could have removed the hard question to show a perfect score, but I kept it and wrote down the miss. If a missing rule stays hidden, it does harm: someone can act on a wrong answer, or something can end up in the wrong place.

## Practice

Practice: 1 C, 3 B, 4 D, 5 B, 6 A, 7 C, 8 B, 9 B, 10 D, 11 C, 12 D, 13 D, 14 C, 15 A

10 of 14 right. Question 2 is left out, because I saw its answer before I chose one. I worked with my teacher, who explained the English and gave me hints on some of the questions.

## Reflection

- What I learned: Search by meaning: the server understands from the sentence what is being asked. The ideas of passages, embeddings, using the same model, similarity, the threshold, abstaining and citations became clear to me.
- What was hard, and how I got past it: I still mix things up with the threshold, and embeddings are hard for me to understand. I got past it with Claude's guidance, in Roman Urdu and with easy examples.
- What I will learn next on my own: pgvector, embeddings and the threshold, until I understand them well.
