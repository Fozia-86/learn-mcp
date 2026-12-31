# The plan for skills

Written in instruction 2 of step 10, before the code. Tools say what the model can do. A skill says how to do a job with them.

## How a skill travels from the server to the AI app

| # | The app asks | The server answers | In the shop |
| :--- | :--- | :--- | :--- |
| 1 | `skills/list` | Each skill's name, description, and a manifest: every file with its size and fingerprint (SHA-256) | The list of cards, each with a seal |
| 2 | `skills/get` | The same entry for one skill, when the app has only its address | "Show me the entry for this card" |
| 3 | (asks the user) | Nothing: the approval happens in the app, and it is tied to the fingerprints | The owner says yes to this exact card |
| 4 | `resources/read` | The text of `SKILL.md`, and later any other file, only when needed | Open the card and read it |

The app then compares the size and fingerprint of what it read with the manifest. If a file changes, its fingerprint changes, so the old approval no longer counts and the app asks again.

## The two skills

| | `monthly-sales-review` | `company-playbook` |
| :--- | :--- | :--- |
| For whom | Every company, the same text | One company only |
| Where the text comes from | A file in the repo, `src/skills/monthly-sales-review/SKILL.md`, versioned with the tools | Built on each request from that company's row in Neon |
| Holds | The steps of a review and which tools to use. No company's data | Sales target, product terms, sign-off steps |
| Who changes it | Us, with a commit and a deploy | A company admin, with `update_company_playbook` |
| Address | `skill://monthly-sales-review/SKILL.md` | `skill://company-playbook/SKILL.md`, the same for everyone. The company comes from the token, never from the address |

## What the SDK does, and what we decide

`@modelcontextprotocol/server/ext/skills` answers the skills methods, declares the extension, and works out sizes and fingerprints. We decide:

1. **Who sees which skill.** The server gets the caller's company from the step 7 tenant context, and lists only that company's playbook.
2. **The cache scope.** The list depends on the caller, so it is `private`. A `public` list could be reused for another company.
3. **Company text is data.** An admin's words are shown as quoted data under a clear heading, never as instructions to the model.

## Order of work

1. Write `monthly-sales-review` (instruction 3) and serve it (instruction 4).
2. Add the `company_playbook` table (migration 0011, with row-level security), the admin tool and the second skill (instruction 5).
3. Test that one company never sees another's playbook through `skills/list`, `skills/get` or `resources/read`, and that a member can't call the admin tool.
4. Move procedures out of the tool descriptions (instruction 6), then deploy and test (instruction 7).
