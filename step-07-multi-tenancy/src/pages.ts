// The small pages the OAuth flow needs, served by this Worker.
// Better Auth redirects the browser here with a signed query string
// (sig, ba_param and the original request). The page sends that string back
// as oauth_query, so Better Auth can trust which sign-in request it was.
//
// The pages use plain HTML and a few lines of script, and write any text
// from the URL with textContent (never innerHTML), so it can't inject markup.

// Rebuild the signed oauth_query from the page's own URL: keep sig, ba_param
// and every parameter that ba_param names (the same rule as Better Auth's
// client plugin).
const SIGNED_QUERY_SCRIPT = `
function signedOAuthQuery() {
  const params = new URLSearchParams(location.search);
  const named = new Set(params.getAll("ba_param"));
  const out = new URLSearchParams();
  for (const [key, value] of params) {
    if (key === "sig" || key === "ba_param" || named.has(key)) out.append(key, value);
  }
  return out.toString();
}
async function post(path, body) {
  const response = await fetch(path, {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify({ ...body, oauth_query: signedOAuthQuery() }),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.message || data.error_description || "Something went wrong (" + response.status + ")");
  return data;
}
function showError(error) {
  document.getElementById("error").textContent = error.message;
}
`;

const STYLE = `
body { font-family: system-ui, sans-serif; max-width: 26rem; margin: 3rem auto; padding: 0 1rem; color: #1f2328; }
h1 { font-size: 1.4rem; } label { display: block; margin-top: .8rem; }
input { width: 100%; padding: .5rem; margin-top: .2rem; box-sizing: border-box; }
button { margin-top: 1rem; padding: .6rem 1rem; } #error { color: #b42318; margin-top: 1rem; }
.muted { color: #59636e; font-size: .9rem; }
`;

function page(title: string, body: string): Response {
  // The shared functions come first: a page's own script may need them straight away.
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title><style>${STYLE}</style>
<script>${SIGNED_QUERY_SCRIPT}</script></head><body>${body}</body></html>`;
  return new Response(html, {
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      // Don't let another site show these pages in a frame (clickjacking).
      "X-Frame-Options": "DENY",
      "Content-Security-Policy": "frame-ancestors 'none'",
      "Cache-Control": "no-store",
    },
  });
}

export function signInPage(): Response {
  return page(
    "Sign in to Stockroom sales",
    `<h1>Sign in to Stockroom sales</h1>
<p class="muted">An AI app wants to read your company's sales data. Sign in, or create an account, to continue.</p>
<form id="form">
  <label id="name-label" hidden>Your name <input id="name" autocomplete="name"></label>
  <label>Email <input id="email" type="email" autocomplete="email" required></label>
  <label>Password (12 characters or more) <input id="password" type="password" autocomplete="current-password" minlength="12" required></label>
  <button id="submit" type="submit">Sign in</button>
</form>
<p><a href="#" id="toggle">New here? Create an account</a></p>
<hr>
<h2>Sign in with your company</h2>
<p class="muted">If your company has set up single sign-on, enter your work email. You'll sign in on your company's own page.</p>
<form id="sso-form">
  <label>Work email <input id="sso-email" type="email" autocomplete="email" required></label>
  <button type="submit">Continue with your company</button>
</form>
<p id="error" role="alert"></p>
<script>
// After the company's sign-in, come back to the same authorize request,
// now signed in, so the OAuth flow carries on to our consent page.
function resumeAuthorizeURL() {
  const params = new URLSearchParams(location.search);
  const named = new Set(params.getAll("ba_param"));
  const out = new URLSearchParams();
  for (const [key, value] of params) if (named.has(key)) out.append(key, value);
  return "/api/auth/oauth2/authorize?" + out.toString();
}
document.getElementById("sso-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  try {
    const response = await fetch("/api/auth/sign-in/sso", {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({ email: document.getElementById("sso-email").value, callbackURL: resumeAuthorizeURL() }),
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.message || "No company sign-in is set up for that email.");
    // data.url is the company's own sign-in page.
    if (data.url) location.href = data.url;
  } catch (error) { showError(error); }
});
let creating = false;
document.getElementById("toggle").addEventListener("click", (event) => {
  event.preventDefault();
  creating = !creating;
  document.getElementById("name-label").hidden = !creating;
  document.getElementById("submit").textContent = creating ? "Create account" : "Sign in";
  event.target.textContent = creating ? "I already have an account" : "New here? Create an account";
});
document.getElementById("form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const email = document.getElementById("email").value;
  const password = document.getElementById("password").value;
  try {
    const data = creating
      ? await post("/api/auth/sign-up/email", { name: document.getElementById("name").value || email, email, password })
      : await post("/api/auth/sign-in/email", { email, password });
    // Better Auth answers with the next step of the OAuth flow (the consent page).
    if (data.url) location.href = data.url;
  } catch (error) { showError(error); }
});
</script>`,
  );
}

// Shown while connecting, only to people in more than one company. One click makes that
// company the session's active one, then the OAuth flow goes on to the consent page.
// Better Auth lists only this person's companies, and refuses any other.
export function selectCompanyPage(): Response {
  return page(
    "Which company?",
    `<h1>Which company?</h1>
<p class="muted">The AI app will see this company's data only. To use another company later, connect again and pick it.</p>
<div id="companies"></div>
<p id="error" role="alert"></p>
<script>
async function choose(organizationId) {
  try {
    await post("/api/auth/organization/set-active", { organizationId });
    const data = await post("/api/auth/oauth2/continue", { postLogin: true });
    if (data.url) location.href = data.url;
  } catch (error) { showError(error); }
}
async function load() {
  const response = await fetch("/api/auth/organization/list", { headers: { Accept: "application/json" } });
  if (!response.ok) throw new Error("Couldn't load your companies. Start again from the AI app.");
  const companies = await response.json();
  if (companies.length === 0) throw new Error("You don't belong to a company here. Ask your company's admin to add you.");
  for (const company of companies) {
    const button = document.createElement("button");
    button.textContent = company.name;
    button.addEventListener("click", () => choose(company.id));
    const row = document.createElement("p");
    row.append(button);
    document.getElementById("companies").append(row);
  }
}
load().catch(showError);
</script>`,
  );
}

export function consentPage(): Response {
  return page(
    "Allow access to your sales data?",
    `<h1>Allow access to your sales data?</h1>
<p><strong id="client"></strong> wants to use Stockroom sales as you, for <strong id="company">your company</strong> only: read its sales data, add orders and, if you are an admin, manage its people and settings.</p>
<p>After you answer, you go back to <strong id="redirect"></strong>. If you don't recognise that address, click Deny.</p>
<p class="muted">App ID: <span id="client-id"></span><br>Requested: <span id="scope"></span></p>
<button id="allow">Allow</button> <button id="deny">Deny</button>
<p id="error" role="alert"></p>
<script>
const query = new URLSearchParams(location.search);
const clientId = query.get("client_id") || "";
// Show where the browser will be sent back to, so a look-alike app with
// someone else's address is easy to spot. (Better Auth has already checked
// it is one of the app's registered addresses.)
let redirectHost = "(unknown)";
try { redirectHost = new URL(query.get("redirect_uri") || "").host; } catch {}
document.getElementById("redirect").textContent = redirectHost;
document.getElementById("client-id").textContent = clientId || "(none)";
document.getElementById("scope").textContent = query.get("scope") || "(none)";
// The app's registered name, not one taken from the address bar.
document.getElementById("client").textContent = "An AI app";
fetch("/api/auth/oauth2/public-client?" + new URLSearchParams({ client_id: clientId }), { credentials: "same-origin" })
  .then((r) => (r.ok ? r.json() : null))
  .then((c) => { if (c && c.client_name) document.getElementById("client").textContent = c.client_name; })
  .catch(() => {});
// Which company this approval is for: the session's active one.
Promise.all(["get-session", "organization/list"].map((path) =>
  fetch("/api/auth/" + path, { headers: { Accept: "application/json" } }).then((r) => r.json())))
  .then(([current, companies]) => {
    const company = companies.find((c) => c.id === current.session.activeOrganizationId);
    if (company) document.getElementById("company").textContent = company.name;
  })
  .catch(() => {});
async function answer(accept) {
  try {
    const data = await post("/api/auth/oauth2/consent", { accept });
    if (data.url) location.href = data.url;
  } catch (error) { showError(error); }
}
document.getElementById("allow").addEventListener("click", () => answer(true));
document.getElementById("deny").addEventListener("click", () => answer(false));
</script>`,
  );
}

// An invited person comes here from the link the admin sent. The link holds no secret:
// Better Auth shows an invitation only to a signed-in person whose verified email it is for.
export function invitationsPage(): Response {
  return page(
    "Your invitations",
    `<h1>Your invitations</h1>
<form id="form" hidden>
  <p>Sign in with the email address that was invited.</p>
  <label>Email <input id="email" type="email" autocomplete="email" required></label>
  <label>Password <input id="password" type="password" autocomplete="current-password" required></label>
  <button type="submit">Sign in</button>
</form>
<p id="who" class="muted"></p>
<div id="invitations"></div>
<p id="done" role="status"></p>
<p id="error" role="alert"></p>
<script>
const $ = (id) => document.getElementById(id);
async function call(path, body) {
  const response = await fetch("/api/auth/" + path, {
    method: body ? "POST" : "GET",
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const data = await response.json().catch(() => null);
  if (!response.ok) throw new Error((data && data.message) || "Something went wrong (" + response.status + ")");
  return data;
}
async function answer(invitation, accept) {
  try {
    await call("organization/" + (accept ? "accept" : "reject") + "-invitation", { invitationId: invitation.id });
    $("invitations").replaceChildren();
    $("done").textContent = accept
      ? "You joined " + invitation.organizationName + ". Now connect the server again in your AI app and pick this company."
      : "You refused the invitation.";
  } catch (error) { showError(error); }
}
async function load() {
  const current = await call("get-session");
  if (!current) { $("form").hidden = false; return; }
  $("who").textContent = "Signed in as " + current.user.email;
  if (!current.user.emailVerified) throw new Error("This email address is not verified yet, so it can't accept invitations. Ask the person who runs this server.");
  const open = (await call("organization/list-user-invitations")).filter((i) => new Date(i.expiresAt) > new Date());
  if (open.length === 0) $("done").textContent = "You have no open invitations.";
  for (const invitation of open) {
    const row = document.createElement("p");
    row.textContent = invitation.organizationName + " invites you as " + invitation.role + ". ";
    for (const [label, accept] of [["Accept", true], ["Refuse", false]]) {
      const button = document.createElement("button");
      button.textContent = label;
      button.addEventListener("click", () => answer(invitation, accept));
      row.append(button, " ");
    }
    $("invitations").append(row);
  }
}
$("form").addEventListener("submit", async (event) => {
  event.preventDefault();
  try {
    await call("sign-in/email", { email: $("email").value, password: $("password").value });
    location.reload();
  } catch (error) { showError(error); }
});
load().catch(showError);
</script>`,
  );
}

// A company admin links their identity provider here. Only an admin of the
// company can save it (Better Auth checks, and so does our hook in auth.ts).
// The client secret is typed here, in the admin's own browser, and goes
// straight to our server: it never passes through a chat.
export function ssoSetupPage(origin: string): Response {
  return page(
    "Set up company sign-in (SSO)",
    `<h1>Set up company sign-in (SSO)</h1>
<div id="signed-out" hidden>
  <p>Sign in as your company's admin first.</p>
  <form id="admin-form">
    <label>Email <input id="admin-email" type="email" autocomplete="email" required></label>
    <label>Password <input id="admin-password" type="password" autocomplete="current-password" required></label>
    <button type="submit">Sign in</button>
  </form>
</div>
<div id="signed-in" hidden>
  <p class="muted">Signed in as <strong id="who"></strong>. The provider will be linked to your current company. To change a saved provider (for example a new client secret), fill the form again with the same provider ID.</p>
  <form id="sso-setup">
    <label>Provider ID (letters, numbers and dashes) <input id="providerId" pattern="[a-z0-9-]{3,40}" required value="entra"></label>
    <p class="muted">Redirect URI to add in your identity provider:<br><code id="callback"></code></p>
    <label>Staff email domain (for example contoso.onmicrosoft.com) <input id="domain" required></label>
    <fieldset>
      <legend>Microsoft Entra ID: fill the addresses from your tenant ID</legend>
      <label>Directory (tenant) ID <input id="tenant"></label>
      <button type="button" id="fill-entra">Fill for Entra</button>
    </fieldset>
    <label>Issuer <input id="issuer" type="url" required></label>
    <label>Authorization endpoint <input id="authorizationEndpoint" type="url" required></label>
    <label>Token endpoint <input id="tokenEndpoint" type="url" required></label>
    <label>Keys (JWKS) endpoint <input id="jwksEndpoint" type="url" required></label>
    <label>Client ID <input id="clientId" required></label>
    <label>Client secret: its <strong>Value</strong>, not its Secret ID <input id="clientSecret" type="password" autocomplete="off" required></label>
    <label>Email claim (Entra test users often have none: use preferred_username) <input id="emailClaim" value="preferred_username"></label>
    <button type="submit">Save provider</button>
  </form>
</div>
<p id="done" role="status"></p>
<p id="error" role="alert"></p>
<script>
const ORIGIN = ${JSON.stringify(origin)};
const $ = (id) => document.getElementById(id);
function showCallback() { $("callback").textContent = ORIGIN + "/api/auth/sso/callback/" + $("providerId").value; }
let organizationId = null;
async function load() {
  const response = await fetch("/api/auth/get-session", { headers: { Accept: "application/json" } });
  const data = response.ok ? await response.json() : null;
  if (!data || !data.session) { $("signed-out").hidden = false; return; }
  organizationId = data.session.activeOrganizationId;
  $("who").textContent = data.user.email;
  $("signed-in").hidden = false;
  showCallback();
}
$("providerId").addEventListener("input", showCallback);
$("fill-entra").addEventListener("click", () => {
  const t = $("tenant").value.trim();
  // An empty tenant ID would still build addresses, and Microsoft answers them with a 404.
  if (!/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(t)) {
    $("error").textContent = "Paste the Directory (tenant) ID first. It looks like 11111111-2222-3333-4444-555555555555.";
    return;
  }
  $("error").textContent = "";
  $("issuer").value = "https://login.microsoftonline.com/" + t + "/v2.0";
  $("authorizationEndpoint").value = "https://login.microsoftonline.com/" + t + "/oauth2/v2.0/authorize";
  $("tokenEndpoint").value = "https://login.microsoftonline.com/" + t + "/oauth2/v2.0/token";
  $("jwksEndpoint").value = "https://login.microsoftonline.com/" + t + "/discovery/v2.0/keys";
});
$("admin-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const response = await fetch("/api/auth/sign-in/email", {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify({ email: $("admin-email").value, password: $("admin-password").value }),
  });
  if (!response.ok) { $("error").textContent = "Sign-in failed."; return; }
  location.reload();
});
$("sso-setup").addEventListener("submit", async (event) => {
  event.preventDefault();
  $("error").textContent = ""; $("done").textContent = "";
  const emailClaim = $("emailClaim").value.trim();
  const provider = {
      providerId: $("providerId").value,
      issuer: $("issuer").value,
      domain: $("domain").value.trim().toLowerCase(),
      oidcConfig: {
        clientId: $("clientId").value.trim(),
        clientSecret: $("clientSecret").value,
        skipDiscovery: true,
        authorizationEndpoint: $("authorizationEndpoint").value,
        tokenEndpoint: $("tokenEndpoint").value,
        jwksEndpoint: $("jwksEndpoint").value,
        tokenEndpointAuthentication: "client_secret_post",
        scopes: ["openid", "email", "profile"],
        ...(emailClaim ? { mapping: { email: emailClaim } } : {}),
      },
  };
  const send = (path, body) => fetch(path, {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify(body),
  });
  // Already saved? Update it (for example with a new client secret).
  // Not found (404)? Register it for this company.
  let response = await send("/api/auth/sso/update-provider", provider);
  let updated = response.ok;
  if (response.status === 404) {
    response = await send("/api/auth/sso/register", { ...provider, organizationId });
  }
  const data = await response.json().catch(() => ({}));
  $("clientSecret").value = "";
  if (!response.ok) { $("error").textContent = data.message || "Saving failed (" + response.status + ")."; return; }
  $("done").textContent = (updated ? "Updated." : "Saved.") + " Staff with @" + $("domain").value + " emails can now use 'Sign in with your company'.";
});
load();
</script>`,
  );
}
