// Instruction 9: "sign in with your company" (SSO). A pretend company
// identity provider (IdP) answers the token and key requests, so the whole
// flow runs here: the admin links the IdP, a staff member connects an AI app
// by signing in with their company account, and our server still decides
// what they may do.
import { env } from "cloudflare:workers";
import { SignJWT, exportJWK, generateKeyPair } from "jose";
import { afterEach, describe, expect, it, vi } from "vitest";
import { callTool } from "./helpers";
import { BASE, REDIRECT_URI, base64url, connect, ok, send, signUpAndConnect } from "./oauth";

const IDP = "https://idp.karachifoods.example";
const DOMAIN = "karachifoods.example";
const CLIENT_ID = "stockroom-test-client";

afterEach(() => vi.restoreAllMocks());

// Cookie header from a response's Set-Cookie lines (name=value pairs only).
function cookiesFrom(response: Response, previous = ""): string {
  const jar = new Map(previous.split("; ").filter(Boolean).map((c) => c.split("=", 2) as [string, string]));
  for (const line of response.headers.getSetCookie()) {
    const [pair] = line.split(";");
    const [name, ...rest] = pair.split("=");
    jar.set(name, rest.join("="));
  }
  return [...jar].map(([k, v]) => `${k}=${v}`).join("; ");
}

async function signUp(name: string, email: string) {
  const response = await send("/api/auth/sign-up/email", {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: BASE },
    body: JSON.stringify({ name, email, password: "a-long-test-password" }),
  });
  const data = await ok(response.clone(), "sign-up");
  return { userId: data.user.id as string, cookie: cookiesFrom(response) };
}

async function activeOrg(cookie: string): Promise<string> {
  const data = await ok(await send("/api/auth/get-session", { headers: { Cookie: cookie } }), "session");
  return data.session.activeOrganizationId;
}

function registerProvider(cookie: string, organizationId: string | undefined, providerId: string, domain = DOMAIN) {
  return send("/api/auth/sso/register", {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: BASE, Cookie: cookie },
    body: JSON.stringify({
      providerId,
      issuer: IDP,
      domain,
      ...(organizationId ? { organizationId } : {}),
      oidcConfig: {
        clientId: CLIENT_ID,
        clientSecret: "test-only-client-secret",
        skipDiscovery: true,
        authorizationEndpoint: `${IDP}/authorize`,
        tokenEndpoint: `${IDP}/token`,
        jwksEndpoint: `${IDP}/jwks`,
        tokenEndpointAuthentication: "client_secret_post",
        scopes: ["openid", "email", "profile"],
      },
    }),
  });
}

// The pretend IdP: answers our server's calls to its token and keys URLs.
async function fakeIdp(staff: { sub: string; email: string; name: string }) {
  const { privateKey, publicKey } = await generateKeyPair("RS256");
  const jwk = { ...(await exportJWK(publicKey)), kid: "k1", alg: "RS256", use: "sig" };
  let nonce: string | undefined;
  const realFetch = globalThis.fetch;
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : input.toString());
    // Before calling an IdP, the server looks up its address (on Workers this
    // goes to Cloudflare's DNS-over-HTTPS). The test IdP isn't real, so answer
    // the lookup here with a public address.
    if (url.hostname === "cloudflare-dns.com") {
      const isA = url.searchParams.get("type") === "A";
      return Response.json({ Status: 0, Answer: isA ? [{ name: url.searchParams.get("name"), type: 1, TTL: 60, data: "203.0.113.10" }] : [] });
    }
    if (url.origin !== IDP) return realFetch(input, init);
    if (url.pathname === "/jwks") return Response.json({ keys: [jwk] });
    if (url.pathname === "/token") {
      const idToken = await new SignJWT({ email: staff.email, name: staff.name, email_verified: true, ...(nonce ? { nonce } : {}) })
        .setProtectedHeader({ alg: "RS256", kid: "k1" })
        .setIssuer(IDP)
        .setAudience(CLIENT_ID)
        .setSubject(staff.sub)
        .setIssuedAt()
        .setExpirationTime("5m")
        .sign(privateKey);
      return Response.json({ access_token: "idp-access-token", token_type: "Bearer", expires_in: 300, id_token: idToken });
    }
    return new Response("not found", { status: 404 });
  });
  return { setNonce: (value: string | null) => (nonce = value ?? undefined) };
}

// Sign in at the company's identity provider and come back with our session cookie.
async function companySignIn(providerId: string, staff: { sub: string; email: string; name: string }) {
  const idp = await fakeIdp(staff);
  const start = await send("/api/auth/sign-in/sso", {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: BASE },
    body: JSON.stringify({ email: staff.email, callbackURL: "/" }),
  });
  const toIdp = new URL((await ok(start.clone(), "sign-in/sso")).url);
  idp.setNonce(toIdp.searchParams.get("nonce"));
  const callback = await send(
    `/api/auth/sso/callback/${providerId}?` + new URLSearchParams({ code: "idp-code", state: toIdp.searchParams.get("state") ?? "" }),
    { headers: { Cookie: cookiesFrom(start) } },
  );
  vi.restoreAllMocks();
  return { location: callback.headers.get("location") ?? "", cookie: cookiesFrom(callback, cookiesFrom(start)) };
}

const membershipsOf = async (userId: string) =>
  (await env.AUTH_DB.prepare("select organizationId, role from member where userId = ?").bind(userId).all<{ organizationId: string; role: string }>()).results;

describe("company sign-in (SSO)", () => {
  it("only a company admin can link an identity provider, and only to their company", async () => {
    const admin = await signUp("Ali", `ali-${crypto.randomUUID()}@example.com`);
    const orgId = await activeOrg(admin.cookie);

    // No company given: refused, so nobody can claim an email domain for themselves.
    expect((await registerProvider(admin.cookie, undefined, `p-${crypto.randomUUID().slice(0, 8)}`)).status).toBe(403);

    // Someone from another company can't link a provider to Ali's company.
    const outsider = await signUp("Omar", `omar-${crypto.randomUUID()}@example.com`);
    const response = await registerProvider(outsider.cookie, orgId, `p-${crypto.randomUUID().slice(0, 8)}`);
    expect(response.ok).toBe(false);
  });

  it("staff sign in with their company account, join that company as members, and get OUR token", async () => {
    // 1. Ali (admin of his company) links the company's identity provider.
    const admin = await signUp("Ali", `ali-${crypto.randomUUID()}@example.com`);
    const orgId = await activeOrg(admin.cookie);
    const providerId = `kf-${crypto.randomUUID().slice(0, 8)}`;
    await ok(await registerProvider(admin.cookie, orgId, providerId), "register provider");

    // 2. An AI app (Claude, ChatGPT) starts connecting; Sara isn't signed in.
    const client = await ok(
      await send("/api/auth/oauth2/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ client_name: "Test app", redirect_uris: [REDIRECT_URI], token_endpoint_auth_method: "none" }),
      }),
      "client",
    );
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
          state: "app-state",
          resource: `${BASE}/mcp`,
        }),
    );
    const signInUrl = new URL(authorize.headers.get("location") ?? "", BASE);
    expect(signInUrl.pathname).toBe("/sign-in");

    // 3. On our sign-in page she clicks "Sign in with your company"
    //    (the page builds the same resume URL as here).
    const named = new Set(signInUrl.searchParams.getAll("ba_param"));
    const resume = new URLSearchParams();
    for (const [key, value] of signInUrl.searchParams) if (named.has(key)) resume.append(key, value);
    const email = `sara-${crypto.randomUUID().slice(0, 8)}@${DOMAIN}`;
    const idp = await fakeIdp({ sub: `entra-${crypto.randomUUID()}`, email, name: "Sara" });
    const ssoStart = await send("/api/auth/sign-in/sso", {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: BASE },
      body: JSON.stringify({ email, callbackURL: `/api/auth/oauth2/authorize?${resume}` }),
    });
    const { url: idpUrl } = await ok(ssoStart.clone(), "sign-in/sso");
    const toIdp = new URL(idpUrl);
    expect(toIdp.origin).toBe(IDP); // she is sent to her COMPANY's sign-in page
    idp.setNonce(toIdp.searchParams.get("nonce"));
    let cookie = cookiesFrom(ssoStart);

    // 4. The company signs her in and sends her back to our callback.
    const callback = await send(
      `/api/auth/sso/callback/${providerId}?` + new URLSearchParams({ code: "idp-code", state: toIdp.searchParams.get("state") ?? "" }),
      { headers: { Cookie: cookie } },
    );
    expect(callback.status).toBe(302);
    cookie = cookiesFrom(callback, cookie);
    const back = new URL(callback.headers.get("location") ?? "", BASE);
    expect(back.pathname).toBe("/api/auth/oauth2/authorize");

    // 5. Back at the authorize step, now signed in: our own consent page.
    const again = await send(back.pathname + back.search, { headers: { Cookie: cookie } });
    const consentUrl = new URL(again.headers.get("location") ?? "", BASE);
    expect(consentUrl.pathname).toBe("/consent");
    const consent = await ok(
      await send("/api/auth/oauth2/consent", {
        method: "POST",
        headers: { "Content-Type": "application/json", Origin: BASE, Cookie: cookie },
        body: JSON.stringify({ accept: true, oauth_query: consentUrl.search.slice(1) }),
      }),
      "consent",
    );
    const code = new URL(consent.url).searchParams.get("code") ?? "";

    // 6. The app gets a token made by OUR server for /mcp (never the IdP's token).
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
          resource: `${BASE}/mcp`,
        }),
      }),
      "token",
    );
    const claims = JSON.parse(atob(tokens.access_token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/")));
    expect(claims.iss).not.toBe(IDP);
    expect(claims.org_id).toBe(orgId); // she is in Ali's company...

    // 7. ...as a MEMBER: our member table decides, not the identity provider.
    const row = await env.AUTH_DB.prepare("select role from member where userId = ? and organizationId = ?")
      .bind(claims.sub, orgId)
      .first<{ role: string }>();
    expect(row?.role).toBe("member");
    const list = await callTool("describe_schema", {}, tokens.access_token);
    expect(list.isError).toBeFalsy();
    const members = await callTool("list_company_members", {}, tokens.access_token);
    expect(members.isError).toBe(true);
    // And she did NOT get a personal company of her own.
    const all = await env.AUTH_DB.prepare("select count(*) as n from member where userId = ?").bind(claims.sub).first<{ n: number }>();
    expect(all?.n).toBe(1);
  });

  // Step 07, instruction 6: what happens when someone belongs to two companies.
  describe("in two companies", () => {
    async function companyWithSso() {
      const admin = await signUp("Ali", `ali-${crypto.randomUUID()}@example.com`);
      const orgId = await activeOrg(admin.cookie);
      const providerId = `kf-${crypto.randomUUID().slice(0, 8)}`;
      // A domain of its own: the sign-in page finds the provider by the email's domain.
      const domain = `${providerId}.example`;
      await ok(await registerProvider(admin.cookie, orgId, providerId, domain), "register provider");
      const sara = { sub: `entra-${crypto.randomUUID()}`, email: `sara@${domain}`, name: "Sara" };
      return { orgId, providerId, sara };
    }

    it("company sign-in starts in the linked company, and the picker still lets them choose the other", async () => {
      const { orgId, providerId, sara } = await companyWithSso();
      const { cookie } = await companySignIn(providerId, sara);
      expect(await activeOrg(cookie)).toBe(orgId);
      const { user } = await ok(await send("/api/auth/get-session", { headers: { Cookie: cookie } }), "session");

      const zara = await signUpAndConnect("Zara");
      await env.AUTH_DB.prepare("insert into member (id, organizationId, userId, role, createdAt) values (?, ?, ?, 'admin', ?)")
        .bind(crypto.randomUUID(), zara.orgId, user.id, new Date().toISOString())
        .run();

      const first = await connect(cookie, { company: orgId });
      const second = await connect(cookie, { company: zara.orgId });
      expect([first.sawPicker, first.orgId]).toEqual([true, orgId]);
      expect([second.sawPicker, second.orgId]).toEqual([true, zara.orgId]);
      // One person, two connections, and a role of their own in each company.
      expect((await callTool("list_company_members", {}, first.token)).isError).toBe(true);
      expect((await callTool("list_company_members", {}, second.token)).isError).toBeFalsy();
    });

    it("someone removed here joins again at their next company sign-in, until the identity provider refuses them", async () => {
      const { orgId, providerId, sara } = await companyWithSso();
      const { cookie } = await companySignIn(providerId, sara);
      const { user } = await ok(await send("/api/auth/get-session", { headers: { Cookie: cookie } }), "session");
      await env.AUTH_DB.prepare("delete from member where userId = ?").bind(user.id).run();
      await companySignIn(providerId, sara);
      expect(await membershipsOf(user.id)).toEqual([{ organizationId: orgId, role: "member" }]);
    });

    it("company sign-in never takes over an older password account with the same email", async () => {
      const { providerId, sara } = await companyWithSso();
      const old = await signUp("Sara", sara.email);
      const before = await membershipsOf(old.userId);
      const { location } = await companySignIn(providerId, sara);
      // Refused: that email was never verified, so the account may not be Sara's at all.
      expect(new URL(location, BASE).searchParams.get("error")).toBe("account not linked");
      expect(await membershipsOf(old.userId)).toEqual(before);
    });
  });

  it("the admin can update a saved provider (a new client secret); an outsider can't", async () => {
    const admin = await signUp("Ali", `ali-${crypto.randomUUID()}@example.com`);
    const orgId = await activeOrg(admin.cookie);
    const providerId = `kf-${crypto.randomUUID().slice(0, 8)}`;
    await ok(await registerProvider(admin.cookie, orgId, providerId), "register provider");
    // Registering it again is refused, so the setup page updates instead.
    expect((await registerProvider(admin.cookie, orgId, providerId)).ok).toBe(false);
    const update = (cookie: string, id = providerId) =>
      send("/api/auth/sso/update-provider", {
        method: "POST",
        headers: { "Content-Type": "application/json", Origin: BASE, Cookie: cookie },
        body: JSON.stringify({ providerId: id, oidcConfig: { clientSecret: "a-new-test-only-secret" } }),
      });
    // A provider that doesn't exist yet: 404, so the setup page registers it.
    expect((await update(admin.cookie, "not-saved-yet")).status).toBe(404);
    expect((await update(admin.cookie)).ok).toBe(true);
    const outsider = await signUp("Omar", `omar-${crypto.randomUUID()}@example.com`);
    expect((await update(outsider.cookie)).ok).toBe(false);
  });

  it("an email domain with no company sign-in set up is refused", async () => {
    const response = await send("/api/auth/sign-in/sso", {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: BASE },
      body: JSON.stringify({ email: "someone@no-sso.example", callbackURL: "/" }),
    });
    expect(response.ok).toBe(false);
  });
});

// Keep the helper import used even when only some tests run.
void signUpAndConnect;
