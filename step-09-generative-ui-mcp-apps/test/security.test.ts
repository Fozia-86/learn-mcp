// Instruction 8's security review, as tests: tokens, redirect URIs,
// secrets and CORS.
import { describe, expect, it } from "vitest";
import { checkSecret } from "../src/auth";
import { mcpResponse } from "./helpers";
import { BASE, REDIRECT_URI, ok, send, signUpAndConnect } from "./oauth";

async function registerClient() {
  return ok(
    await send("/api/auth/oauth2/register", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ client_name: "Test app", redirect_uris: [REDIRECT_URI], token_endpoint_auth_method: "none" }),
    }),
    "register",
  );
}

describe("token validation", () => {
  it("won't make a token for a server it doesn't protect", async () => {
    // The auth server only knows our /mcp URL, so asking for another
    // resource stops the flow before any token exists.
    await expect(signUpAndConnect("Omar", "https://other-server.example/mcp")).rejects.toThrow();
  });

  it("refuses a token made with no resource at all", async () => {
    const plain = await signUpAndConnect("Hina", null);
    const response = await mcpResponse("tools/list", {}, undefined, plain.token);
    expect(response.status).toBe(401);
  });
});

describe("redirect URIs", () => {
  it("never sends the browser to an address the app did not register", async () => {
    const client = await registerClient();
    const response = await send(
      "/api/auth/oauth2/authorize?" +
        new URLSearchParams({
          response_type: "code",
          client_id: client.client_id,
          redirect_uri: "https://evil.example/steal",
          scope: "openid",
          code_challenge: "x".repeat(43),
          code_challenge_method: "S256",
          state: "test",
        }),
    );
    const location = response.headers.get("location") ?? "";
    expect(location.startsWith("https://evil.example")).toBe(false);
  });

  it("refuses to register a plain http redirect address", async () => {
    const response = await send("/api/auth/oauth2/register", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ client_name: "Bad app", redirect_uris: ["http://evil.example/cb"], token_endpoint_auth_method: "none" }),
    });
    expect(response.ok).toBe(false);
  });
});

describe("secrets", () => {
  it("refuses a missing, short or placeholder BETTER_AUTH_SECRET", () => {
    expect(() => checkSecret(undefined)).toThrow();
    expect(() => checkSecret("too-short")).toThrow();
    expect(() => checkSecret("replace-with-a-long-random-secret")).toThrow();
    expect(checkSecret("a".repeat(44))).toHaveLength(44);
  });
});

describe("CORS and cross-site requests", () => {
  it("refuses a sign-in posted from another website (CSRF)", async () => {
    const response = await send("/api/auth/sign-in/email", {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: "https://evil.example" },
      body: JSON.stringify({ email: "nobody@example.com", password: "a-long-test-password" }),
    });
    expect(response.status).toBe(403);
  });

  it("lets browsers call /mcp but never with cookies, because it uses bearer tokens", async () => {
    const response = await mcpResponse("tools/list", {}, undefined, null);
    expect(response.headers.get("access-control-allow-origin")).toBe("*");
    expect(response.headers.get("access-control-allow-credentials")).toBeNull();
    expect(response.headers.get("access-control-expose-headers")).toContain("WWW-Authenticate");
  });
});
