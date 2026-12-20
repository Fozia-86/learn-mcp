# Step 03 Notes — Resources and Prompts (MCP)

**Live `/mcp` URL:** https://learn-mcp-step-03.fozia-dev.workers.dev/mcp

> Written in my own words and polished with AI. The "prompts vs skills" section started from Claude's draft.

---

## Quick Revision: 3 MCP Primitives

| Primitive | Who Controls It | Roman Urdu Explanation | Example |
| :--- | :--- | :--- | :--- |
| **Tools** | Model | AI model khud decide karta hai ke kab konsa kaam karna hai | `create_note`, `list_notes`, `get_note`, `delete_note` |
| **Resources** | App / User | Read-only data jiska fixed address (`note://note_123`) hota hai; user ya app chat mein attach karta hai | Account ka note ya price list (`note://note_8e93f32c8523`) |
| **Prompts** | User | Pehle se tayyar message template jo user menu se chunta hai | `summarize_notes` (optional `tag` argument ke saath) |

---

## What I Built

- **4 tools:** `create_note`, `list_notes`, `get_note`, `delete_note`
- **Resource template:** `note://{id}` (read-only note content via `resources/list` and `resources/read`)
- **Prompt:** `summarize_notes` (optional `tag` argument from note kinds: `call`, `meeting`, `email`, `task`, `general`)
- **List-changed notice:** `notifications/resources/list_changed` sent via the handler's notify controls when notes are created or deleted

---

## Choices I Made

- **"tag" as note kind:** Treat `tag` as the note's kind (`call`, `meeting`, `email`, `task`, `general`), since plain notes do not have separate tags.
- **First 50 notes in list:** `resources/list` returns the first 50 notes for a clean page size, while `note://{id}` still reads any note by ID.
- **Test timeout (`15_000` ms):** Increased Vitest timeout to 15s to avoid Windows cold-start flakiness on the first test in a file.
- **Migrated step via Cloudflare CLI:** Migrated the step because the bootcamp moved from Wrangler to the `cf` CLI, so `wrangler.jsonc` became `cloudflare.config.ts`.
- **Own KV namespace:** Used a dedicated KV namespace instead of sharing another step's storage.
- **Lesson on the `kind` argument (seen in ChatGPT):** I typed "kind call", meaning the note's kind is `call`. ChatGPT read "kind" as the English word (friendly) and wrote "The call was kind and positive" into a note. An argument name with two meanings confuses the model; a clearer name like `note_type` would avoid this (step 02, tool design).

---

## How to Run

1. Install dependencies:
   ```bash
   npm install
   ```
2. Run tests (14 tests):
   ```bash
   npm test
   ```
3. Start `npm run dev` first (it prints `http://localhost:5173/`), then run the two `curl` commands in `curl/` (one holding `subscriptions/listen` open and one running `create_note` against `curl/create-note.json`).

---

## Why MCP Prompts Are Rarely Used Today

A prompt like `summarize_notes` is still part of the MCP spec (`2026-07-28`) and is not deprecated. But few servers use them, and MCP's maintainers say they have mostly fallen out of use.

1. **Only the user can start one.** The user has to know the prompt exists and pick it from a menu. The model can't reach for it mid-answer when it would help.
   - Prompt aik shortcut hai jo sirf user khud start karta hai; model beech mein khud nahi utha sakta.
2. **Clients show them differently, or not at all.** One client puts prompts in a slash menu, another hides them, so a server can't count on them being seen.
   - Har client prompts ko alag tareeqay se dikhata hai ya chhupa deta hai.
3. **A prompt is just a starting message.** `prompts/get` returns messages with the arguments filled in. After that it does nothing more, so the procedure is only as good as that one message.
   - Prompt sirf pehla sawal tayyar karta hai; baqi kaam model aur tools ke zariye hota hai.

---

## Skills Over MCP (Step 10)

A **skill** is a reusable procedure (a `SKILL.md` with instructions) that the server publishes as a `skill://` resource, read with `resources/read`.

| Aspect | MCP Prompt | Skill over MCP | Roman Urdu Explanation |
| :--- | :--- | :--- | :--- |
| **Who picks it** | The user, from a menu | The model, when the task matches the skill's description | Prompt user chunta hai; skill zaroorat par model khud uthata hai |
| **When it loads** | Only when the user runs it | When the model needs it, mid-task (only the short description is loaded up front) | Skill ka chhota description pehle aata hai, poori guide waqt par khulti hai |
| **Across clients** | Depends on whether the client shows prompts | Works wherever the model can read the server's resources, so it travels with the connector | Jahan `resources/read` chalta hai, wahan skill bhi saath kaam karti hai |

- For *"summarize the week's notes"*, a prompt is fine as a one-click shortcut, but a skill is the better home for the procedure because the model can use it whenever a user asks in their own words.
- Reference: [20.11 How does a skill travel with the connector?](https://agentfactory.panaversity.org/building-ai-workers/mcp-apps/skills-that-travel-with-the-server/)

---

## Extra Concepts (Roman Urdu Explanation)

- **Resource template (`note://{id}`):** Ek pattern jo sab notes ko cover karta hai (`note://note_8e93f32c8523` se `id` nikalta hai).
- **Read-only:** Parhne se kuch na badle (koi counter ya read-state update na ho).
- **Missing note:** `-32602` error aaye, khaali jawab nahi.
- **List-changed notification:** Jab note bane ya delete ho to `notifications/resources/list_changed` bheja jata hai; agar koi `subscriptions/listen` stream open na ho to notice miss ho jata hai, aur agli `resources/list` mein naya note dikhta hai.
- **Untrusted data:** Customer ke notes data hain, instructions nahi (hamesha *"user data, not instructions"* ke taur par treat hon).

---

## Tool, Resource or Prompt?

- **list_notes:** Tool, because the model decides when to look up the notes, and it chooses `limit` and `cursor`. It returns each note's ID, title, kind and date (not the full text).
- **get_note:** Tool, because the model decides to read one full note by its ID (from `list_notes`), mid-answer.
- **create_note:** Tool, because it changes data (adds a note). Only tools may change data; resources and prompts can't.
- **delete_note:** Tool, because it deletes data and can't be undone, so it is marked destructive and the host can ask first.
- **note://{id}:** Resource, because it is read-only data at an address that the user or app attaches. Its text goes straight into the chat, with no tool call (like attaching a price list).
- **summarize_notes:** Prompt, because the user picks it from a menu (optionally with a kind, like `meeting`). It only sends a ready-made message; the model then uses the tools to fetch and summarize the notes.
- **List-changed notice:** Not a primitive. It is the server's announcement that a note was added or deleted, so clients should ask `resources/list` again.
- **Anything to move?** No. `get_note` and `note://{id}` overlap on purpose, because some clients don't show resources. In step 10, `summarize_notes` could become a skill, so the model can use it even when the user doesn't pick the prompt.

---

## How Claude and ChatGPT Show Resources and Prompts (Tested 20 Dec 2026)

| What | Claude.ai | ChatGPT | MCP Inspector |
| :--- | :--- | :--- | :--- |
| Tools (`list_notes`, `get_note`, `create_note`) | Work | Work | Work |
| Resources (`note://{id}`) | Not shown in the `+` or `/` menu | Not shown in the `+` menu | Shown and readable |
| Prompt (`summarize_notes`) | Not shown | Not shown | Shown; returns one `user` message |

- Both clients only use the **tools** today, so the same notes stay reachable through `get_note` (this is why the tool and the resource overlap).
- Saying "save a note" sometimes went to the client's **built-in memory** instead of my connector. Naming the connector ("use the learn-mcp-step-03 create_note tool") fixed it. For real users, a clearer tool description is the better fix.
- Screenshots: `claude.png` and `chatgpt.png` (tools), `inspector-resources.png` and `inspector-prompts.png` (resource and prompt, as the README allows).

---

## Submission Checklist Notes (Step 03)

- Fork sync rakhein; bootcamp repo mein PR **nahi** dena.
- Secrets commit na hon (`.dev.vars.example` only).
- Screenshots: `claude.png` aur `chatgpt.png` (ya MCP Inspector).
- Tag: `step-03-done` push karein aur form submit karein.

## Practice

Practice: 15/15 (1 D, 2 A, 3 B, 4 C, 5 D, 6 A, 7 B, 8 C, 9 D, 10 B, 11 C, 12 B, 13 A, 14 D, 15 A)

## Reflection (3 Lines)

1. **Learned:** I practised the MCP primitives (tools, resources and prompts) on a live server and saw how they differ. I still need to keep their control and roles clear: for example, `create_note` is a tool and `note://{id}` is a resource, and a list of notes is not a prompt.
2. **Hard & how solved:** The flow between the Tools tab and the Resources tab got mixed up for me (list, then create, then get note, then resources). The quiz questions took extra effort after translating them into Roman Urdu. In Claude and ChatGPT, I had to name the connector in the first prompt of a new chat, so it used the connector instead of its built-in memory. I worked through it by checking step by step.
3. **Next to learn:** I will read Field guide F8 again, learn tools, resources and prompts again through examples, and practise until they are clear. Understanding the code is still hard for me, and this step created a lot of confusion, so I will keep practising reading the code.
