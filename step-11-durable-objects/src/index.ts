// Step 11: the sales server for many companies, with screens (src/widgets.ts) and skills (src/skills.ts). Business data is in Neon Postgres,
// sign-in data in D1. src/tenant.ts decides which company a request is for.
// Tools (the model picks): list_orders, get_sales_summary and create_order
// (src/orders.ts), the draft order tools (src/drafts.ts),
// describe_schema, answer_business_question and compare_designs (src/sales.ts),
// search_sales_policy, find_products and add_policy_document (src/search.ts),
// and the company tools: members, invitations and settings (src/company.ts).
// The notes tools of steps 2 to 4 are gone: this server now answers from sales data.
import { env } from "cloudflare:workers";
import { createMcpHandler } from "agents/mcp/server";
import { McpServer, type McpRequestContext } from "@modelcontextprotocol/server";
import { requireMcpAuth } from "@better-auth/mcp";
import { createAuth, mcpResourceUrl } from "./auth";
import { registerCompanyTools } from "./company";
import { registerDraftTools } from "./drafts";
import { registerOrderTools } from "./orders";
import { consentPage, invitationsPage, selectCompanyPage, signInPage, ssoSetupPage } from "./pages";
import { registerPlaybookTool } from "./playbook";
import { registerSalesTools } from "./sales";
import { registerSearchTools } from "./search";
import { resolveTenant, tenantFrom } from "./tenant";
import { registerSkills } from "./skills";
import { registerWidgets } from "./widgets";

// ---------- The server: a fresh McpServer for every request ----------

// The factory gets the request's context. src/index.ts has already checked
// the token and attached who is calling, so every tool below can use `who`.
function createServer(context: McpRequestContext): McpServer {
  // The caller's company, user, role and tier. Every tool gets `who`, so a user only
  // ever reaches the data of the company they connected with.
  const who = tenantFrom(context.authInfo);
  const server = new McpServer({ name: "learn-mcp-step-11", version: "0.11.0" });

  registerOrderTools(server, who);
  registerDraftTools(server, who);
  registerSalesTools(server, who);
  registerSearchTools(server, who);
  registerCompanyTools(server, who, auth);
  registerPlaybookTool(server, who);
  registerWidgets(server);
  registerSkills(server, who);

  return server;
}

// Created ONCE when the Worker starts; it holds no request data.
const mcpHandler = createMcpHandler(createServer);

// Better Auth, created once. It keeps no user data in memory: users,
// sessions and tokens live in D1.
const auth = createAuth(env);
const MCP_RESOURCE = mcpResourceUrl(env);

// A JSON-RPC error that browsers may read (CORS), for answers that don't
// come from the MCP handler itself.
function denied(status: 403 | 503, message: string): Response {
  return Response.json(
    { jsonrpc: "2.0", id: null, error: { code: -32001, message } },
    { status, headers: { "Access-Control-Allow-Origin": "*" } },
  );
}

// The door: /mcp needs a valid token. requireMcpAuth checks the token's
// signature (against our own keys), issuer, expiry and audience (it must be
// made for MCP_RESOURCE, not any other server). With no token, or a bad one,
// it answers 401 with a WWW-Authenticate header that points to
// /.well-known/oauth-protected-resource/mcp, which is how Claude and ChatGPT
// find where to sign in.
const protectedMcp = requireMcpAuth(
  auth,
  async (request, claims) => {
    const userId = claims.sub;
    const orgId = claims.org_id;
    if (typeof userId !== "string" || typeof orgId !== "string") {
      return denied(403, "This token has no user or company. Disconnect and connect the server again.");
    }
    // Membership and role are looked up now, on every request, not read from the token.
    // If the lookup itself fails we don't know which database is theirs, so we stop here.
    const tenant = await resolveTenant(env.AUTH_DB, userId, orgId).catch((error: Error) => {
      console.error(`Finding the company failed for org:${orgId}: ${error.name}`);
      return "unavailable" as const;
    });
    if (tenant === "unavailable") return denied(503, "The server can't reach its database right now. Try again in a minute.");
    if (!tenant) {
      return denied(403, "You are no longer a member of this company, so you can't use this server.");
    }
    const token = request.headers.get("Authorization")?.replace(/^Bearer\s+/i, "") ?? "";
    return mcpHandler.fetch(request, {
      authInfo: {
        token,
        clientId: typeof claims.azp === "string" ? claims.azp : "unknown",
        scopes: typeof claims.scope === "string" ? claims.scope.split(" ") : [],
        expiresAt: claims.exp,
        resource: new URL(MCP_RESOURCE),
        // Read by tenantFrom() in createServer.
        extra: { tenant },
      },
    });
  },
  { resource: MCP_RESOURCE },
);

// Browsers (such as the MCP Inspector) see 401s only if CORS allows it, and
// need WWW-Authenticate exposed to find the sign-in server.
async function withCors(response: Response): Promise<Response> {
  if (response.headers.has("Access-Control-Allow-Origin")) return response;
  const copy = new Response(response.body, response);
  copy.headers.set("Access-Control-Allow-Origin", "*");
  copy.headers.set("Access-Control-Expose-Headers", "WWW-Authenticate");
  return copy;
}

// The Worker must export the class, so that Cloudflare can start objects from it.
export { UserState } from "./user-state";

export default {
  async fetch(request, env, ctx) {
    const { pathname } = new URL(request.url);

    // The sign-in server: /api/auth/* (sign-in, tokens, keys) and the
    // /.well-known/* discovery documents AI apps read to find it.
    if (pathname.startsWith("/api/auth/") || pathname.startsWith("/.well-known/")) {
      return auth.handler(request);
    }
    // The pages a person sees while connecting an AI app.
    if (request.method === "GET" && pathname === "/sign-in") return signInPage();
    if (request.method === "GET" && pathname === "/select-company") return selectCompanyPage();
    if (request.method === "GET" && pathname === "/consent") return consentPage();
    // Where an invited person accepts (or refuses) an invitation.
    if (request.method === "GET" && pathname === "/invitations") return invitationsPage();
    // Where a company admin links their identity provider (SSO).
    if (request.method === "GET" && pathname === "/sso-setup") return ssoSetupPage(new URL(env.BETTER_AUTH_URL).origin);

    if (pathname === "/mcp") {
      // A browser's CORS preflight carries no token by design: let the MCP
      // handler answer it. Every real MCP request goes through the token check.
      if (request.method === "OPTIONS") return mcpHandler(request, env, ctx);
      return withCors(await protectedMcp(request));
    }
    return new Response("Not found", { status: 404 });
  },
} satisfies ExportedHandler<Env>;
