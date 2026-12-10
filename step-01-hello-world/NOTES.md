# Step 01: Hello World — my notes

**Live MCP URL:** https://learn-mcp-step-01.fozia-dev.workers.dev/mcp

A minimal, stateless remote MCP server on Cloudflare Workers with two tools:

- `greet` — takes a required `name` (1 to 100 characters, spaces trimmed) and returns a greeting. An empty name is refused with a clear error.
- `get_time` — takes an optional IANA `timezone` (for example `Asia/Karachi`) and returns the current time. Defaults to UTC; an unknown timezone returns a clear error.

## How it is built

- `src/index.ts`: the `createMcpHandler` handler is created **once** at module level and serves `/mcp`. Its factory `createServer()` builds a **fresh** `McpServer` for every request, so nothing about one request is shared with another.
- Zod schemas describe each tool's input and output (TypeScript type, runtime check and JSON Schema in one).
- Packages (pinned): `agents` 0.35.1, `@modelcontextprotocol/server` 2.4.0 (MCP SDK v2), `zod` 4.6.7, `wrangler` 4.172.1, TypeScript 7.0.2 (type-check only), Vitest 5.1.2 with `@cloudflare/vitest-plugin` 1.11.1.

## Run, test and deploy (Windows PowerShell, inside `step-01-hello-world`)

```powershell
npm install            # install the packages in package.json
npm run typecheck      # wrangler types && tsc (no errors = pass)
npm test               # 2 tests: 20 concurrent greet calls + empty name refused
npm run dev            # local server at http://localhost:8787/mcp
npx @modelcontextprotocol/inspector@2.18.0   # Streamable HTTP, URL above
npx wrangler login     # once, to allow deploys to my Cloudflare account
npm run deploy         # wrangler deploy -> public workers.dev URL
```

## Connecting

- **Claude:** Customize → Connectors → Add custom connector, URL above, sign-in method "No sign-in". In a chat, turn the connector on and ask Claude to greet someone. Screenshot: `claude.png`.
- **ChatGPT:** chatgpt.com/plugins → + → Add custom MCP server, URL above, "No authentication", create as a plugin. In a chat, type `@learn-mcp-step-01` and ask it to use `greet`. Screenshot: `chatgpt.png`.
- Extra local-testing screenshots from the MCP Inspector are in `screenshots/`.

## Things I noticed

- The Inspector (v2.18.0) connected with the older protocol (2025-11-25, shown as LEGACY); `createMcpHandler` still answers it, while my code follows the 2026-07-28 stateless style.
- `greet` keeps the name exactly as typed (`fozia` stays lowercase) — a tool-design idea for step 02.

## Practice questions

Practice: 1 B, 2 D, 3 A, 4 C, 5 A, 6 C, 7 B, 8 D, 9 B, 10 C (10/10)

### My practice notes (in my words)

**1. Module Scope vs. Request Scope (Concurrency & State)**
- Concept: Cloudflare Workers mein jo object file ke top (module level) par banta hai, wo poore Isolate mein share hota hai. Agar `McpServer` bahar banaya jaye toh ek hi waqt mein aane wali requests (`concurrent requests`) ek doosre ka data/state mix kar sakti hain.
- Rule: Har request ke liye naya `McpServer` instance handler factory ke andar banayein.

**2. Remote MCP Server & Transport (Zero-Install)**
- Concept: Agar aik hi assistant ko claude.ai (web), Claude Desktop, aur ChatGPT par bina kisi laptop installation ke chalana ho, toh local bundle (MCPB) kaam nahi aayega.
- Rule: Server ko Streamable HTTP transport ke saath aik HTTPS `/mcp` URL par deploy karein aur har AI app mein bas connector ke taur par add karein.

**3. Debugging: Server vs. Connector Isolation**
- Concept: Jab deploy ke baad Claude tools use na kar sake aur masla samajh na aaye, toh pehle server aur client ko alag-alag check karein.
- Rule: Sab se pehle [MCP Inspector](https://modelcontextprotocol.io/docs/tools/inspector) ko seedha deployed `/mcp` URL se connect karke tools list aur call karein.

**4. Stateless MCP Architecture (2026-07-28 Spec)**
- Concept: Serverless platforms (jaise Workers) par requests kisi bhi instance par ja sakti hain, is liye memory ya KV mein session IDs store karne ki zaroorat nahi hoti.
- Rule: Server ko stateless rakhein — koi session save na karein; har request khud apna protocol version aur capabilities saath lati hai.

**5. LLM Tool Selection & Descriptions**
- Concept: AI model code nahi parhta, balki sirf tool ka naam, description, aur input parameter names dekh kar faisla karta hai.
- Rule: Har tool ki description mein wazeh likhein ke wo kya karta hai aur kab use karna hai, aur parameters ke saaf naam (jaise `timezone`) rakhein.

**6. `compatibility_date` aur UTC Timezone**
- Concept: [Cloudflare Workers](https://workers.cloudflare.com/) global level par UTC calendar follow karte hain. Pakistan (UTC+5) mein raat 12 ke baad agla din shuru ho jata hai jabke UTC mein abhi pichla din chal raha hota hai.
- Rule: `compatibility_date` ko hamesha UTC ki aaj ki tareekh par set karein, local calendar par nahi.

**7. Safe Agentic Coding (Plan First)**
- Concept: Kisi anjaan (`unfamiliar`) repository mein AI agent ko seedha bara kaam karne aur deploy karne ki ijazat dene se ghalat assumptions ki wajah se code kharab ho sakta hai.
- Rule: Pehle AI se plan banwayein, usay requirements se check karein, aur approve karne ke baad hi edits ki ijazat dein.

**8. Claude Desktop Code Tab: Local Environment**
- Concept: Claude Desktop ke Code tab mein Cloud, SSH, aur Local environments hote hain.
- Rule: Apne computer ke local folder mein files edit karne aur `wrangler dev` chalane ke liye Local environment select karein.

**9. Concurrency Testing (Proving Statelessness)**
- Concept: Sirf ek user se test karne se yeh saabit nahi hota ke server users ka data mix nahi karta.
- Rule: Aik hi waqt mein 20 concurrent requests alag-alag naamon ke saath bhej kar check karein ke har reply mein wahi naam wapas aaya hai ya nahi.

**10. Serverless (Workers) vs. Always-On VM**
- Concept: Hamesha chalne wali VM ka bill 24 ghante aata hai aur scaling khud karni parti hai.
- Rule: Kam traffic se shuru hokar tezi se barhne wale projects ke liye Cloudflare Workers behtareen hain kyunke yeh foran start hote hain, demand par khud scale karte hain, aur idle hone par zero cost rakhte hain.

## Reflection

What I learned:

* MCP Architecture: Learned the difference between Host (Claude/ChatGPT), Client (the MCP connector), and Server (Cloudflare Worker hosting the tools).
* Request Isolation: Learned why creating a fresh `McpServer` for every request keeps the server stateless and prevents users' data from mixing.
* TypeScript, Zod & Tools: Understood how to read/write TypeScript functions, validate inputs with Zod (`.trim()` to remove spaces, `.min(1)` to avoid empty inputs), and use `nvm`, `npm`, `npm run dev`, and `wrangler` for local development.

What was hard, and how I got past it:

* What was hard: Understanding request isolation, reading TypeScript function syntax, and figuring out what `nvm`, `npm`, `wrangler`, and Zod methods (`.trim()`, `.min(1)`) do.
* How I got past it: I read the code line-by-line, looked up how Zod validates inputs, and practiced running the server locally with `npm run dev` and `wrangler` until the request flow became clear.

What I will learn next on my own:

* Understanding TypeScript and reading/writing code and functions more confidently.
* Defining MCP tools properly and writing clear, effective tool descriptions so the AI selects the right tool.
* Using Claude (Claude Code and Claude Desktop) effectively as a development workflow tool.
* Building interactive MCP Apps (UI widgets) and testing deployed servers with MCP Inspector.
