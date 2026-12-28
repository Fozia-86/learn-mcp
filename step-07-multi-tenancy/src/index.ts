// Step 07: the sales server for many companies. Business data is in Neon Postgres,
// sign-in data in D1. src/tenant.ts decides which company a request is for.
// Tools (the model picks): list_orders, get_sales_summary and create_order
// (src/orders.ts),
// describe_schema, answer_business_question and compare_designs (src/sales.ts),
// and list_company_members (admins only).
// The notes tools of steps 2 to 4 are gone: this server now answers from sales data.
import { env } from "cloudflare:workers";
import { createMcpHandler } from "agents/mcp/server";
import { McpServer, type McpRequestContext } from "@modelcontextprotocol/server";
import { requireMcpAuth } from "@better-auth/mcp";
import { z } from "zod";
import { createAuth, mcpResourceUrl } from "./auth";
import { registerOrderTools } from "./orders";
import { consentPage, selectCompanyPage, signInPage, ssoSetupPage } from "./pages";
import { registerSalesTools } from "./sales";
import { resolveTenant, tenantFrom } from "./tenant";

// ---------- Schemas: inputs are tight, so a bad call fails early and clearly ----------

const ListMembersInput = z.object({
  limit: z
    .number()
    .int()
    .min(1)
    .max(100)
    .default(50)
    .describe("How many members to return, 1 to 100. Default 50"),
});
const Member = z.object({
  name: z.string(),
  email: z.string(),
  role: z.string().describe("member or admin"),
  joinedAt: z.string().describe("When they joined the company"),
});
type Member = z.infer<typeof Member>;
const ListMembersOutput = z.object({ members: z.array(Member) });

// A recoverable error: isError tells the model the call failed, and the text
// says what to do next. We return it instead of throwing (book lesson 17.3).
function toolError(message: string) {
  return { isError: true, content: [{ type: "text" as const, text: message }] };
}

// ---------- The server: a fresh McpServer for every request ----------

// The factory gets the request's context. src/index.ts has already checked
// the token and attached who is calling, so every tool below can use `who`.
function createServer(context: McpRequestContext): McpServer {
  // The caller's company, user, role and tier. Every tool gets `who`, so a user only
  // ever reaches the data of the company they connected with.
  const who = tenantFrom(context.authInfo);
  const server = new McpServer({ name: "learn-mcp-step-07", version: "0.7.0" });

  registerOrderTools(server, who);
  registerSalesTools(server, who);

  server.registerTool(
    "list_company_members",
    {
      title: "List company members (admins only)",
      description:
        "List the people in the user's company with their name, email, role (member or admin) and when they joined. Only company admins may use this; for members it returns a 403 error. Use this when an admin asks who is in their company or what role someone has.",
      inputSchema: ListMembersInput,
      outputSchema: ListMembersOutput,
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async ({ limit }) => {
      // The role check runs on EVERY call, inside the handler. Hiding a tool
      // from a list would not stop a client that calls it by name.
      // who.role was looked up in D1 for this very request.
      if (who.role !== "admin") {
        return toolError(
          "403 Forbidden: list_company_members is only for company admins, and your role is member. Ask an admin of your company for the member list.",
        );
      }
      // Only the caller's own company (who.orgId, from the token).
      const { results } = await env.AUTH_DB.prepare(
        `select u.name as name, u.email as email, m.role as role, cast(m.createdAt as text) as joinedAt
           from member m join user u on u.id = m.userId
          where m.organizationId = ?
          order by m.createdAt
          limit ?`,
      )
        .bind(who.orgId, limit)
        .all<Member>();
      const members = results.map((row) => Member.parse(row));
      const lines = members.map((m) => `- ${m.name} <${m.email}>: ${m.role}`);
      return {
        content: [{ type: "text", text: `Your company has ${members.length} member(s):\n${lines.join("\n")}` }],
        structuredContent: { members },
      };
    },
  );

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
