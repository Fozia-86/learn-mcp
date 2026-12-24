// Test helper: signs a new user up and runs the real OAuth flow, the same
// steps Claude or ChatGPT run when they connect, to get an access token.
// (It registers a test client with Dynamic Client Registration, because a
// test can't host a Client ID Metadata Document.)
import { exports } from "cloudflare:workers";

export const BASE = "http://localhost";
export const REDIRECT_URI = "https://client.example/callback";

export function send(path: string, init: RequestInit = {}) {
  return exports.default.fetch(new Request(BASE + path, { redirect: "manual", ...init }));
}

export function base64url(bytes: ArrayBuffer | Uint8Array): string {
  const array = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  return btoa(String.fromCharCode(...array)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export async function ok(response: Response, step: string) {
  if (!response.ok) throw new Error(`${step} failed: ${response.status} ${await response.text()}`);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- loose JSON from the auth server
  return (await response.json()) as any;
}

export interface SignedIn {
  token: string;
  userId: string;
  orgId: string;
  email: string;
}

// resource: the server the token is for. Claude and ChatGPT send our /mcp
// URL; a test passes another value (or null for none) to get a token that
// is NOT made for /mcp.
export async function signUpAndConnect(name: string, resource: string | null = `${BASE}/mcp`): Promise<SignedIn> {
  // 1. The AI app registers itself (DCR fallback).
  const client = await ok(
    await send("/api/auth/oauth2/register", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ client_name: "Test app", redirect_uris: [REDIRECT_URI], token_endpoint_auth_method: "none" }),
    }),
    "register",
  );

  // 2. The person creates an account (this signs them in and makes their company).
  const email = `${name.toLowerCase()}-${crypto.randomUUID()}@example.com`;
  const signUp = await send("/api/auth/sign-up/email", {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: BASE },
    body: JSON.stringify({ name, email, password: "a-long-test-password" }),
  });
  const user = await ok(signUp.clone(), "sign-up");
  const cookie = (signUp.headers.get("set-cookie") ?? "").split(";")[0];

  // 3. The app asks to be authorized, with PKCE and the /mcp resource.
  const verifier = base64url(crypto.getRandomValues(new Uint8Array(32)));
  const challenge = base64url(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier)));
  const authorize = await send(
    "/api/auth/oauth2/authorize?" +
      new URLSearchParams({
        response_type: "code",
        client_id: client.client_id,
        redirect_uri: REDIRECT_URI,
        scope: "openid profile email offline_access",
        code_challenge: challenge,
        code_challenge_method: "S256",
        state: "test",
        ...(resource ? { resource } : {}),
      }),
    { headers: { Cookie: cookie } },
  );
  const consentUrl = new URL(authorize.headers.get("location") ?? "", BASE);

  // 4. The person clicks Allow on the consent page.
  const consent = await ok(
    await send("/api/auth/oauth2/consent", {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: BASE, Cookie: cookie },
      body: JSON.stringify({ accept: true, oauth_query: consentUrl.search.slice(1) }),
    }),
    "consent",
  );
  const code = new URL(consent.url).searchParams.get("code") ?? "";

  // 5. The app swaps the code for an access token made for /mcp.
  const tokens = await ok(
    await send("/api/auth/oauth2/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "authorization_code",
        code,
        redirect_uri: REDIRECT_URI,
        client_id: client.client_id,
        code_verifier: verifier,
        ...(resource ? { resource } : {}),
      }),
    }),
    "token",
  );
  // A token made for a resource is a JWT we can read; one without is opaque.
  const parts = String(tokens.access_token).split(".");
  const claims = parts.length === 3 ? JSON.parse(atob(parts[1].replace(/-/g, "+").replace(/_/g, "/"))) : {};
  return { token: tokens.access_token, userId: user.user.id, orgId: claims.org_id, email };
}
