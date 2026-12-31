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

export interface SignedIn extends Connected {
  userId: string;
  email: string;
  cookie: string; // the browser session, to connect again as the same person
}

export interface Connected {
  token: string;
  refreshToken: string;
  clientId: string;
  orgId: string; // the company in the token
  sawPicker: boolean; // did "Which company?" appear?
}

const json = (cookie: string, body: unknown): RequestInit => ({
  method: "POST",
  headers: { "Content-Type": "application/json", Origin: BASE, Cookie: cookie },
  body: JSON.stringify(body),
});

// The person creates an account. This signs them in and makes their own company.
export async function signUp(name: string) {
  const email = `${name.toLowerCase()}-${crypto.randomUUID()}@example.com`;
  const response = await send("/api/auth/sign-up/email", json("", { name, email, password: "a-long-test-password" }));
  const { user } = await ok(response.clone(), "sign-up");
  return { userId: user.id as string, email, cookie: (response.headers.get("set-cookie") ?? "").split(";")[0] };
}

// resource: the server the token is for. Claude and ChatGPT send our /mcp
// URL; a test passes another value (or null for none) to get a token that
// is NOT made for /mcp.
export async function signUpAndConnect(name: string, resource: string | null = `${BASE}/mcp`): Promise<SignedIn> {
  const person = await signUp(name);
  return { ...person, ...(await connect(person.cookie, { resource })) };
}

// Connect an AI app as a signed-in person. company: the one to click if the
// "Which company?" page appears.
export async function connect(
  cookie: string,
  { resource = `${BASE}/mcp`, company }: { resource?: string | null; company?: string } = {},
): Promise<Connected> {
  // 1. The AI app registers itself (DCR fallback).
  const client = await ok(
    await send("/api/auth/oauth2/register", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ client_name: "Test app", redirect_uris: [REDIRECT_URI], token_endpoint_auth_method: "none" }),
    }),
    "register",
  );

  // 2. The app asks to be authorized, with PKCE and the /mcp resource.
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
  let page = new URL(authorize.headers.get("location") ?? "", BASE);

  // 3. In more than one company? The person picks one (what the picker page does).
  const sawPicker = page.pathname === "/select-company";
  if (sawPicker) {
    await ok(await send("/api/auth/organization/set-active", json(cookie, { organizationId: company })), "pick company");
    const next = await ok(
      await send("/api/auth/oauth2/continue", json(cookie, { postLogin: true, oauth_query: page.search.slice(1) })),
      "continue",
    );
    page = new URL(next.url, BASE);
  }
  if (page.pathname !== "/consent") throw new Error(`expected the consent page, got ${page.pathname}`);

  // 4. The person clicks Allow on the consent page.
  const consent = await ok(
    await send("/api/auth/oauth2/consent", json(cookie, { accept: true, oauth_query: page.search.slice(1) })),
    "consent",
  );
  const code = new URL(consent.url).searchParams.get("code") ?? "";

  // 5. The app swaps the code for an access token made for /mcp.
  const tokens = await getTokens({
    grant_type: "authorization_code",
    code,
    redirect_uri: REDIRECT_URI,
    client_id: client.client_id,
    code_verifier: verifier,
    ...(resource ? { resource } : {}),
  });
  return {
    token: tokens.access_token,
    refreshToken: tokens.refresh_token,
    clientId: client.client_id,
    orgId: claimsOf(tokens.access_token).org_id,
    sawPicker,
  };
}

export async function getTokens(form: Record<string, string>) {
  return ok(
    await send("/api/auth/oauth2/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams(form),
    }),
    "token",
  );
}

// A token made for a resource is a JWT we can read; one without is opaque.
export function claimsOf(token: string) {
  const parts = token.split(".");
  return parts.length === 3 ? JSON.parse(atob(parts[1].replace(/-/g, "+").replace(/_/g, "/"))) : {};
}
