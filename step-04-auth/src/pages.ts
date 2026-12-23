// The two small pages the OAuth flow needs, served by this Worker.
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
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title><style>${STYLE}</style></head><body>${body}
<script>${SIGNED_QUERY_SCRIPT}</script></body></html>`;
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
    "Sign in to Stockroom notes",
    `<h1>Sign in to Stockroom notes</h1>
<p class="muted">An AI app wants to use your notes. Sign in, or create an account, to continue.</p>
<form id="form">
  <label id="name-label" hidden>Your name <input id="name" autocomplete="name"></label>
  <label>Email <input id="email" type="email" autocomplete="email" required></label>
  <label>Password (12 characters or more) <input id="password" type="password" autocomplete="current-password" minlength="12" required></label>
  <button id="submit" type="submit">Sign in</button>
</form>
<p><a href="#" id="toggle">New here? Create an account</a></p>
<p id="error" role="alert"></p>
<script>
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

export function consentPage(): Response {
  return page(
    "Allow access to your notes?",
    `<h1>Allow access to your notes?</h1>
<p><strong id="client"></strong> wants to use Stockroom notes as you: read, save and delete your notes in your company.</p>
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
