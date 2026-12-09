# Step 00: Readiness check — my notes

## Done when I passed all 7 checks and Documented them here

## Tool versions (checked 2026-12-08, Windows, PowerShell)

| Tool | Version | OK? |
| --- | --- | --- |
| node | v26.14.0 | Yes (needs 24.22.1 or later) |
| npm | 11.19.0 | Yes |
| git | 2.55.0.windows.4 | Yes |
| wrangler (`npx wrangler --version`) | 4.171.1 | Yes |

Note: Node first showed v24.20.0 (too old). `where.exe node` showed two installs, and nvm-windows (`C:\nvm4w`) came first in PATH, so the old version won. Fixed by switching the active version, then opening a new terminal.

## The seven checks

| Check | Passed? | What I read |
| --- | --- | --- |
| 1. Git and GitHub | Fork + clone done (`Fozia-86/learn-mcp`, upstream = `panaversity/learn-mcp`). Commit, tag and push: _to do_ | — |
| 2. The terminal | Yes. Used `$env:STOCKROOM_ENV = "dev"` (PowerShell version of `export`); a new window prints nothing because the variable lives only in that window | Explanation of environment variables and PATH; 14.7 "Where does the key go?" |
| 3. Reading TypeScript | Yes, all three answers right on first try | 14.8 "What does `await` do?" (async/await) |
| 4. HTTP, JSON and APIs | Yes: 200, `application/json; charset=utf-8`, `default_branch` = `main`, 404 if missing | 14.7 "What are the parts of a request?" |
| 5. SQL basics | Yes, with help: worked JOIN → WHERE → GROUP BY stage by stage, then got a retest (`> 10`) right | To read before step 05: 19.2, and 19.3 Blocks 2 and 3 |
| 6. Keeping secrets safe | Yes: found `.dev.vars` lines in `.gitignore`; local = `.dev.vars`, production = `wrangler secret put`; leaked key = rotate (new key, revoke old) first | — |
| 7. Working with Claude in a Claude project | Yes: project instructions say never commit or push; installed the `mcp-server-dev` plugin; `/build-mcp-server` answered "remote HTTP server" (matched my prediction); asked Claude what it can reach and turned off connectors the bootcamp doesn't need | — |

## Reflection

**What I learned:**
I completed the Step 00 setup and studied core programming and backend fundamentals from the Panaversity book (including Chapters 14.4 and 14.8). I learned how asynchronous execution works using async and await, how data is formatted and exchanged via JSON, how REST APIs work, and the basics of SQL.

**What was hard and how I got past it:**
Understanding async and await took time at first, and SQL concepts have been challenging—currently, my clarity on SQL is around 50%. To get past the confusion with async and await, I went back to the Panaversity book lessons and reviewed the fundamentals step-by-step until the execution flow became completely clear.

**What I will learn next on my own:**
Next, I will practice hands-on SQL queries and database basics on my own to solidify the remaining 50% of my understanding before moving deeper into building and connecting the remote MCP server.
