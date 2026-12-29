# Search by meaning: the plan

Written in instruction 2 of step 08, before the code. Stockroom's customers ask questions that their tables can't answer ("can I give a 15% discount to a new customer?"). The server answers from the company's own documents, shows the source, and says so when nothing fits.

## How one question is answered

1. The user asks. The company comes from the verified token, never from the question or a tool input.
2. The Worker turns the question into 1,024 numbers with `bge-m3` on Workers AI. This happens before the database transaction opens, so no transaction waits for the network.
3. In one transaction with the company set, Postgres sorts that company's passages by cosine distance to the question and takes the nearest three.
4. Passages below the threshold are dropped. Each one that stays is returned with its document, line and similarity.
5. If none stays, the tool returns no passages and `abstained: true`, with a message telling the model to say that the policies don't cover it.

## Tables (migration 0009)

| Table | Columns | Key |
| --- | --- | --- |
| `policy_documents` | `org_id`, `document_id` (such as `returns`), `title`, `updated_at` | company + document |
| `policy_passages` | `org_id`, `document_id`, `line`, `content`, `embedding vector(1024)`, `embedding_model` | company + document + line |
| `products` (three new columns) | `description`, `description_embedding vector(1024)`, `description_embedding_model` | unchanged |

- **The company and the embedding are on the same row.** The book tried them in two tables: a search that asked for 5 passages got 3, with no error (lesson 19.13).
- **`embedding_model`** records which model made the numbers. Two models can't be compared, so a search reads only the rows made by its own model.
- Forced row-level security with `USING` and `WITH CHECK`, exactly like step 6.

## Decisions

| Question | Decision | Why |
| --- | --- | --- |
| How is a document split? | One numbered rule = one passage | An answer cites a rule |
| Which model? | `@cf/baai/bge-m3`, 1,024 numbers, for passages and questions alike | The same model must make both |
| What do tests use? | A test embedder with no network, chosen by an environment variable | Tests are free and give the same result each time |
| What is the threshold? | Measured with the question set in instruction 7, not guessed | Each model's scores differ |
| Which documents count? | Only the ones an admin loads | An old document that is never loaded can't be found |
| Where are the vectors? | In Neon, beside the business data | One database and one set of locks |

## Companies stay apart

- The shared database holds the small companies. Row-level security shows a search only its own company's passages, even if the query forgets the company.
- Mega Mart (dedicated tier) has its own database. The same migration runs there, the router from step 7 picks it, and the tools don't know the difference.
- A passage is text that people wrote. The model reads it as data, never as instructions.
- Test: a search by one company never returns another company's passage, in the shared database and between the two databases.

## Tools

| Tool | Who | What it does |
| --- | --- | --- |
| `search_sales_policy` | every member, read-only | Up to three passages with document, line and similarity, or `abstained: true` |
| `find_products` | every member, read-only | Products by the meaning of their descriptions |
| `add_policy_document` | admins | Splits, embeds and stores a document, and replaces its old version in one transaction |

## Question set

`evals/retrieval.json`: 12 questions, six for each of two companies. Five have an answer (the expected document and line), and one is off-topic (`abstain`). The build fails if "found in the top three" or "abstained when it should" drops.

## Later, only if needed

- **Search by words** beside search by meaning, for product codes, if the question set shows that it helps.
- **A vector index (HNSW)** matters with many thousands of passages. With about a dozen for each company, Postgres reads them all and is exact.
