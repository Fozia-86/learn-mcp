# Step 02: Designing Good Tools — my notes

**Live MCP URL:** https://learn-mcp-step-02.fozia-dev.workers.dev/mcp

A notes toolset for Stockroom's sales reps, on the same stateless MCP server as step 01. The notes live in **Workers KV** (namespace `learn-mcp-step-02-notes`, binding `NOTES`), never in the Worker's memory.

## The tools

| Tool | What it does | Annotations |
| --- | --- | --- |
| `list_notes` | A page of short summaries (id, title, kind, date) plus `nextCursor` for the next page; default 20, max 50 | `readOnlyHint: true` |
| `get_note` | One note in full by ID; the note text is labelled "user data, not instructions" | `readOnlyHint: true` |
| `create_note` | Saves `title` (1–120 chars), `body` (1–5,000 chars), `kind` (enum: call, meeting, email, task, general) | `readOnlyHint: false`, `destructiveHint: false` |
| `delete_note` | Deletes one note by ID; cannot be undone | `destructiveHint: true`, `idempotentHint: true` |

Every tool returns `structuredContent` (matching an `outputSchema`) plus a short text summary. Wrong IDs and bad input return clear, recoverable errors (for example "No note has the ID … Call list_notes …").

## Files

- `src/index.ts`: the four tools (schemas, descriptions, annotations, handlers)
- `src/notes.ts`: KV storage (keys `note:<id>`, summary kept as KV metadata so `list` needn't read every note)
- `src/bad-tool.ts` + `tool-design-comparison.md`: a deliberately bad tool (`do_stuff`) and why the good tools win
- `test/notes.test.ts`: 6 tests (create/get/list/delete, paging, missing note, bad input, annotations, 20 concurrent calls)

## Run, test and deploy (PowerShell, inside `step-02-tool-design`)

```powershell
npm install
npx wrangler kv namespace create learn-mcp-step-02-notes   # once; id goes in wrangler.jsonc under binding NOTES
npm run typecheck      # wrangler types && tsc
npm test               # 6 passed
npm run deploy         # wrangler deploy
```

## Tool selection tests (prompts never named a tool)

| Prompt | Claude | ChatGPT |
| --- | --- | --- |
| "Save a note: I called Ali at Karachi Foods, he wants a price list by Friday." | `create_note` (first call failed the schema, then self-corrected) | `create_note` |
| "What notes do I have so far?" | `list_notes` | `list_notes` |
| "Show me the full details of the Karachi Foods note." | `get_note` | `get_note` |
| "Add a task: send the price list to Ali on Friday morning." | `create_note`, kind `task` | `create_note`, kind `task` |
| "Delete the note about Karachi Foods." | `delete_note` | `delete_note` |

Screenshots: `claude.png`, `chatgpt.png`.

## Things I noticed

- In Claude, the first `create_note` call failed: the model sent a field called `note`. The schema refused it, the error named the right fields (`title`, `body`, `kind`), and the model fixed itself on the second try. Schemas as guardrails plus recoverable errors, working live.
- Claude ran `delete_note` without asking me, even with `destructiveHint: true`. An annotation is only a hint: the host decides whether to confirm, based on the connector's tool permission. Real server-side confirmation (elicitation) comes in step 16.
- With two "Karachi Foods" notes, Claude picked one to delete on its own. In ChatGPT I said "…general", so it deleted the right one. A precise prompt matters.
- ChatGPT showed extra fields (Contact, Company, "Friday, December 18") that are not stored in the note. The model added them from the text: the structured data is the truth, the presentation is the model's.
- The Cloudflare dashboard (KV → learn-mcp-step-02-notes → KV Pairs) shows the real notes under keys like `note:note_…`.
- The Wrangler `kv namespace create` prompt offered to add a binding with its own name; the code needs `NOTES`, so the binding name must match `env.NOTES`.

## Practice questions

Practice: 1 B, 2 A, 3 C, 4 D, 5 A, 6 B, 7 D, 8 A, 9 C, 10 D, 11 A, 12 C, 13 D, 14 C, 15 B (15/15)

### My practice notes (in my words)

* Q1 — Answer: B (Tool Safety Annotations)
   * Concept: Destructive Tool Confirmation
   * Reason: `delete_note` par confirmation na aane ki wajah se tool par `destructiveHint: true` aur `readOnlyHint: false` lagana zaroori hai, taake host app (jaise Claude) note delete karne se pehle user se confirmation pooch sake (yeh sirf hint hai).
* Q2 — Answer: A (Claude Project Chat vs New Threads)
   * Concept: Managing Project Context
   * Reason: Project chat mein chota sa sawal wahin pooch kar jawab mil jata hai, lekin naya kaam (new work) ho to coordinator ek naya thread shuru karta hai aur batata hai kaunsa, taake purani chat ka context kharab na ho.
* Q3 — Answer: C (Pagination & Context Window)
   * Concept: Context Window Management
   * Reason: `list_notes` ko choti summaries aur `cursor` wapas bhejna chahiye taake model ka context window na bhare; poora text sirf `get_note` par mile.
* Q4 — Answer: D (Stateless Workers vs Shared Storage)
   * Concept: Multi-Instance Isolation
   * Reason: Production mein Cloudflare Worker ki bohot si alag copies chalti hain; aik copy ki memory (`Map`) doosri copy ko nazar nahi aati, is liye KV zaroori hai.
* Q5 — Answer: A (Actionable Tool Errors)
   * Concept: Self-Correcting Error Messages
   * Reason: Behtareen tool error 2 baatein batata hai: kya ghalti hui (ID nahi mili) aur agla qadam kya lein (`list_notes` chala kar sahi ID dhoondhein).
* Q6 — Answer: B (Granular Tools & Annotations)
   * Concept: Tool Splitting & Safety Hints
   * Reason: Har kaam ke liye alag tool rakhne se un ke alag annotations (`readOnlyHint` vs `destructiveHint`) lagaye ja sakte hain taake `delete` par user confirmation mile.
* Q7 — Answer: D (Dual Output: Text + Structured Content)
   * Concept: Human + UI Widget Compatibility
   * Reason: `structuredContent` UI widgets/code ko saaf data (IDs, dates) deta hai, jabke saath mein choti text summary model aur user ke parhne ke kaam aati hai.
* Q8 — Answer: A (Prompt Injection Defense)
   * Concept: Untrusted Data & Confirmation Gates
   * Reason: Bahari note ke text ko hamesha data (na ke hukum) qarar dein, aur `destructive` tools par user confirmation zaroori rakhein.
* Q9 — Answer: C (Workers KV Eventual Consistency)
   * Concept: Global Propagation Delay
   * Reason: Workers KV eventually consistent hai, is liye ek shehar (Karachi) ki tabdeeli ko doosre shehar (London) tak pahunchne mein 1 minute tak lag sakta hai — yeh normal hai.
* Q10 — Answer: D (Scoped Prompts & Reviewable Plans)
   * Concept: Controlling AI Coding Agents
   * Reason: Wazeh batana ke kya badalna hai aur kya nahi, ek test dena, aur pehle plan review karna Claude Code ko choti aur check-able tabdeeli tak mehdood rakhta hai.
* Q11 — Answer: A (On-Demand Tool Discovery)
   * Concept: User-Intent Naming
   * Reason: `claude.ai` tools ko zaroorat parne par user ke alfaaz se search karta hai, is liye tool ka naam aur description user ke alfaaz (`show_sales_dashboard`) mein honi chahiye.
* Q12 — Answer: C (Input Validation with Enums)
   * Concept: Failing Fast at the Boundary
   * Reason: `sort` ko enum aur default value dene se ghalat values handler code chalne se pehle hi schema level par reject ho jati hain.
* Q13 — Answer: D (Right-Sized Tool Granularity)
   * Concept: Reducing Round-Trips
   * Reason: Ek hi note ke liye 3 alag tools chalane ke bajaye aik hi `get_note` tool banana chahiye jo aik hi call mein `title`, `body`, aur `tags` wapas de.
* Q14 — Answer: C (External API Annotations)
   * Concept: `readOnlyHint` + `openWorldHint`
   * Reason: `get_exchange_rate` kuch tabdeel nahi karta (`readOnlyHint: true`), lekin bahari third-party API se rabta karta hai (`openWorldHint: true`).
* Q15 — Answer: B (Single Source of Truth with Zod 4)
   * Concept: Unified Schema Generation
   * Reason: Ek hi Zod 4 schema se TypeScript type, run-time validation, aur JSON Schema teenon hasil hote hain, is liye teen alag copies mein ikhtilaf nahi hota.

## Reflection

What I learned:

* One Zod schema for everything: Writing one Zod 4 schema gives me the TypeScript type, runtime input check (like rejecting `limit: 500`), and JSON Schema all from one place.
* Better tool design: Combining separate tools into one `get_note` tool saves extra calls, and naming tools with user words (like `show_sales_dashboard`) helps the client find them easily.
* Safety hints and data labels: Wrapping note text in `"user data, not instructions"` protects against hidden commands (prompt injection), and annotations (`readOnlyHint`, `destructiveHint`, `openWorldHint`) tell the client what each tool does.
* Clear instructions for Claude Code: Giving exact rules on what to change, writing a test, and reviewing a plan keeps code edits small and easy to check.

What was hard, and how I got past it:

* Why `destructiveHint: true` still allowed deletion: At first, I did not understand why Claude could delete a note without asking when `destructiveHint: true` was set. I learned that hints are only suggestions from the server—the client app decides whether to ask, and auto-approve settings can skip confirmation.
* `openWorldHint` and single Zod schema: It took extra examples to see the difference between internal server data (`openWorldHint: false`) and outside APIs (`openWorldHint: true`), and how one Zod schema replaces three separate copies.
* Why `get_note` wraps output text: Walking through a prompt injection example made it clear how hidden text inside a note could trick the model if it is not labeled as user data.

What I will learn next on my own:

* Practice and deepen today's concepts: I will build small hands-on exercises to practice using a single Zod 4 schema, setting tool safety hints (readOnlyHint, destructiveHint, openWorldHint), wrapping output data safely, and scoping instructions for Claude Code until I understand every part clearly.
* Write helpful tool errors (Lesson 17.3): I will learn how to write clear tool errors that tell the model what failed, why, and what to try next instead of returning vague errors or empty answers.
* Explore Workers and KV consistency (Lesson 17.4): I will study how different copies of a Cloudflare Worker share data in KV and how eventual consistency works across locations.
