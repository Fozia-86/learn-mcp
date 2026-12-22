// Step 04 instruction 4: the sign-in server is set up and AI apps can find it.
import { env, exports } from "cloudflare:workers";
import { describe, expect, it } from "vitest";

const BASE = "http://localhost";

function get(path: string) {
  return exports.default.fetch(new Request(BASE + path));
}

describe("discovery metadata", () => {
  it("publishes the protected-resource metadata for /mcp", async () => {
    const response = await get("/.well-known/oauth-protected-resource/mcp");
    expect(response.status).toBe(200);
    const body = (await response.json()) as { resource: string; authorization_servers: string[] };
    // The token audience, and where to sign in.
    expect(body.resource).toBe(`${BASE}/mcp`);
    expect(body.authorization_servers).toEqual([`${BASE}/api/auth`]);
  });

  it("publishes the authorization-server metadata, with CIMD on and DCR as the fallback", async () => {
    const response = await get("/.well-known/oauth-authorization-server/api/auth");
    expect(response.status).toBe(200);
    const body = (await response.json()) as Record<string, unknown>;
    expect(body.issuer).toBe(`${BASE}/api/auth`);
    expect(body.client_id_metadata_document_supported).toBe(true);
    expect(body.registration_endpoint).toBe(`${BASE}/api/auth/oauth2/register`);
    expect(body.code_challenge_methods_supported).toContain("S256");
  });
});

describe("sign-up", () => {
  it("creates a personal company with the new user as its admin", async () => {
    const email = `ali-${crypto.randomUUID()}@example.com`;
    const response = await exports.default.fetch(
      new Request(`${BASE}/api/auth/sign-up/email`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Origin: BASE },
        body: JSON.stringify({ name: "Ali", email, password: "a-long-test-password" }),
      }),
    );
    expect(response.status).toBe(200);

    const row = await env.AUTH_DB.prepare(
      `select o.name, m.role, s.activeOrganizationId = o.id as active
         from user u
         join member m on m.userId = u.id
         join organization o on o.id = m.organizationId
         join session s on s.userId = u.id
        where u.email = ?`,
    )
      .bind(email)
      .first<{ name: string; role: string; active: number }>();
    expect(row).toEqual({ name: "Ali's company", role: "admin", active: 1 });
  });
});
