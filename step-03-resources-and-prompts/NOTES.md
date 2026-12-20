# Step 03 notes

Live `/mcp` URL: _(added after the deploy in instruction 6)_

## Why MCP prompts are rarely used today, and how skills over MCP differ

*Drafted by Claude from the step 03 README and the MCP prompts spec; reviewed by me.*

**Prompts today.** A prompt like `summarize_notes` is still part of the MCP spec (2026-07-28) and is not deprecated. But few servers use them, and MCP's maintainers say they have mostly fallen out of use. Why:

- **Only the user can start one.** The user has to know the prompt exists and pick it from a menu. The model can't reach for it mid-answer when it would help.
- **Clients show them differently, or not at all.** One client puts prompts in a slash menu, another hides them, so a server can't count on them being seen.
- **A prompt is just a starting message.** `prompts/get` returns messages with the arguments filled in. After that it does nothing more, so the procedure is only as good as that one message.

**Skills over MCP (step 10).** A skill is a reusable procedure (a `SKILL.md` with instructions) that the server publishes as a `skill://` resource, read with `resources/read`.

| | MCP prompt | Skill over MCP |
| --- | --- | --- |
| Who picks it | The user, from a menu | The model, when the task matches the skill's description |
| When it loads | Only when the user runs it | When the model needs it, mid-task (only the short description is loaded up front) |
| Across clients | Depends on whether the client shows prompts | Works wherever the model can read the server's resources, so it travels with the connector |

So for "summarize the week's notes", a prompt is fine as a one-click shortcut, but a skill is the better home for the *procedure*, because the model can use it whenever a user asks in their own words.
Read: [20.11 How does a skill travel with the connector?](https://agentfactory.panaversity.org/building-ai-workers/mcp-apps/skills-that-travel-with-the-server/)
