# Step 04 Notes — Auth (Better Auth + D1)

**Live `/mcp` URL:** https://learn-mcp-step-04.fozia-dev.workers.dev/mcp

> Draft written with Claude. I will rewrite the parts I need to explain in my own words before I commit. The reflection at the end is mine.

---

## Quick Revision: who does what in sign-in

| Part | Job | Roman Urdu Explanation | In my server |
| :--- | :--- | :--- | :--- |
| **Better Auth (`mcp()`)** | The sign-in server: signs people in and makes tokens | Reception jo pehchaan kar ke wristband (token) deti hai | `/api/auth/*`, `/sign-in`, `/consent` |
| **`/mcp` guard (`requireMcpAuth`)** | Checks every token: signature, issuer, audience, expiry | Darwaze ka guard jo har band check karta hai | No token or a bad one: `401` with `WWW-Authenticate` |
| **D1** | Keeps users, sessions, companies, members and AI apps | Reception ka register | `learn-mcp-step-04-auth` |
| **Organization plugin** | Companies and roles (`member`, `admin`) | Kaun kis company mein hai aur kya kar sakta hai | Role looked up in D1 on every request |
| **SSO plugin** | Lets a company's own login (Microsoft Entra, Okta) prove who someone is | Office card se login, NADRA jaisa dafter pehchaan batata hai | `/sso-setup`, "Sign in with your company" |

---

## What I Built

- **OAuth sign-in** for Claude and ChatGPT with Better Auth: `mcp()`, `jwt()`, `organization()`, `cimd()` (Client ID Metadata Documents, with Dynamic Client Registration kept only as the fallback) and `sso()`.
- **A personal company** for every new email user, with them as its `admin`.
- **Tokens bound to `/mcp`**: each token carries the user (`sub`) and company (`org_id`), and only works for this server.
- **Per-user notes**: KV keys are `org:<orgId>:user:<userId>:note:<noteId>`, so one user can't read, list or delete another user's notes, even with the ID.
- **Admin-only tool** `list_company_members`: members get a `403 Forbidden` tool error.
- **Security review fixes**: the consent page shows the app's name and where it sends you back to; the server refuses to start without a real `BETTER_AUTH_SECRET`; the CIMD fetcher refuses 301, 302, 303, 307 and 308 but lets 304 through.
- **Company sign-in (SSO)**: a company admin links their identity provider at `/sso-setup`, and staff use "Sign in with your company" on the sign-in page.

---

## Choices I Made

- **Email and password sign-in** (12 characters minimum), because it needs no other account.
- **Role from the database, not the token**: a removal or demotion counts on the very next request.
- **SSO staff join as `member`**: our member table decides roles, never the identity provider.
- **Only a company admin can link an identity provider, and only to their own company**: a provider with no company is refused, so nobody can claim an email domain for themselves.
- **Domain verification is off** for SSO, because a test tenant (`<name>.onmicrosoft.com`) can't add a DNS record. For a real client I would turn it on.
- **SSO addresses typed in, not discovered**: `/sso-setup` fills Entra's addresses from the tenant ID, so the server doesn't need to trust Microsoft's site as an "origin" for every request.

---

## How SSO and the connector's OAuth sign-in fit together

1. Claude or ChatGPT calls `/mcp` with no token and gets `401`. It finds our sign-in server and opens `/sign-in`.
2. The staff member clicks **Sign in with your company**. Our server sends them to their company's sign-in page (Microsoft Entra).
3. Entra tells our server who they are (an ID token). Our server checks it, creates or finds the user, and adds them to the company linked to that provider as a `member`.
4. The browser comes back to the same OAuth request, now signed in, and they see **our** consent page.
5. Our server makes **its own** token for `/mcp`. The company's token is never passed to the connector.

**SSO answers "who is this?" Our server still answers "what may they do, and in which company?"**

---

## Enterprise-Managed Authorization (ID-JAG) vs SSO

**How it differs from SSO**

| | SSO | Enterprise-Managed Authorization |
| :--- | :--- | :--- |
| **Who starts it** | The person, on our sign-in page | The AI app, using the company login the person already has |
| **Consent screen** | Yes, each person clicks Allow | No: the company's identity provider decides, by its own policy |
| **Who decides access** | Our server (anyone with a company login can connect) | The company's IT, once, for all staff |
| **What reaches our server** | The person's browser, through our pages | An ID-JAG (Identity Assertion JWT Authorization Grant), sent straight to our token endpoint |

**What our auth server would need to accept an ID-JAG**

1. A token endpoint that accepts the JWT bearer grant (`urn:ietf:params:oauth:grant-type:jwt-bearer`) with the ID-JAG as the assertion.
2. Check the ID-JAG against the identity provider's **published keys** (its JWKS), its **issuer** (a provider a company admin linked), its **audience** (our sign-in server), and its **expiry**.
3. Check that the resource it names is our `/mcp`, and that the client it names is the AI app asking.
4. Map its **subject** (`sub`) to a user. For people who had an account before, fall back to the **email** to find them. Then find their **company** from the provider it came from.
5. Re-check membership and role in our member table, then **issue our own token** for `/mcp`, the same kind Claude and ChatGPT get today.

**Does Better Auth support it yet?** Not in version 1.7.31: the OAuth provider's grant types are `authorization_code`, `client_credentials` and `refresh_token`, and the SSO plugin has no ID-JAG support. A community plugin (`@agentregistrar/better-auth-wag`) claims to add it, but it isn't part of Better Auth, so we did **not** build it.

---

## How to Run

1. Install dependencies:
   ```bash
   npm install
   ```
2. Run tests (43 tests):
   ```bash
   npm test
   ```
3. Local server: `npm run dev`, then open `http://localhost:5173/sign-in`.

---

## Practice Questions

**Score: 13/15**

My answers: 1A, 2C, 3D, 4A, 5B, 6C, 7A, 8D, 9C, 10B, 11B, 12D, 13C, 14B, 15A

**What I got wrong:**

- **Q1: correct answer B (I wrote A).** On the first call with no token, the server answers `401` with a `WWW-Authenticate` header pointing to its protected-resource metadata, so Claude knows where to sign in. I saw exactly this with `curl.exe` on my live server. A `200` with "paste an access key" never starts sign-in and asks the user for a shared secret. I knew it was B; I marked A by mistake.
  - Pehli call bina token: `401` + header jo reception ka pata batata hai. `200` ka matlab "sab theek", is se sign-in shuru hi nahi hota.
  - Read: [18.3 Where does the app send you to sign in?](https://agentfactory.panaversity.org/building-ai-workers/securing-connectors/finding-the-door/)
- **Q10: correct answer A (I wrote B).** When an IT admin decides once which employees may use the connector, with no consent screen for each employee, that is Enterprise-Managed Authorization (the company's identity provider gives an ID-JAG). A long-lived refresh token still makes every employee click Allow once, so the decision stays with each person, not with IT.
  - IT ek baar faisla kare aur kisi ko Allow na dabana pade: ye Enterprise-Managed Authorization hai. Refresh token mein har shakhs ko pehli baar khud Allow dabana padta hai.
  - Read: [20.13 How does a company decide which employees connect?](https://agentfactory.panaversity.org/building-ai-workers/mcp-apps/employees-through-their-company/)

---

## Project Defence (Milestone 1)

Video link: (add here)

---

## Reflection

- **What I learned:** I learned how OAuth and Better Auth work in MCP, why a shared key isn't enough, how per-user keys (`org:<orgId>:user:<userId>:note:<id>`) and server role checks keep data separate, and how signing in through Claude's connector consent flow ties each call to a real user.
- **What was hard and how I got past it:** At first I mixed up Better Auth and SSO, and on Microsoft Entra I mixed up the ID and secret value; re-entering the secret value and updating the SSO code to overwrite existing entries when the same name repeats got it working.
- **What I will learn next on my own:** Re-read Field guide F3 to solidify the difference between Better Auth and SSO, and walk through auth.ts or index.ts line by line so every plugin and auth check is clear.
