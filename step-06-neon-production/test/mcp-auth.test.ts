// Step 04 instruction 5: /mcp needs a valid token, and tools know who calls.
import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { mcp, mcpResponse } from "./helpers";
import { signUpAndConnect } from "./oauth";

describe("the /mcp door", () => {
  it("answers 401 with discovery info when there is no token", async () => {
    const response = await mcpResponse("tools/list", {}, undefined, null);
    expect(response.status).toBe(401);
    const challenge = response.headers.get("WWW-Authenticate") ?? "";
    expect(challenge).toMatch(/^Bearer /);
    expect(challenge).toContain('resource_metadata="http://localhost/.well-known/oauth-protected-resource/mcp"');
  });

  it("refuses a made-up token with 401", async () => {
    const response = await mcpResponse("tools/list", {}, undefined, "not-a-real-token");
    expect(response.status).toBe(401);
  });

  it("lists the tools for a signed-in user", async () => {
    const body = await mcp("tools/list");
    expect(body.result.tools.map((t: { name: string }) => t.name)).toContain("describe_schema");
  });

  it("re-checks membership on every request: a removed member gets 403 at once", async () => {
    const sara = await signUpAndConnect("Sara");
    expect((await mcpResponse("tools/list", {}, undefined, sara.token)).status).toBe(200);
    // An admin removes Sara. Her token is still unexpired.
    await env.AUTH_DB.prepare("delete from member where userId = ?").bind(sara.userId).run();
    const response = await mcpResponse("tools/list", {}, undefined, sara.token);
    expect(response.status).toBe(403);
  });
});
