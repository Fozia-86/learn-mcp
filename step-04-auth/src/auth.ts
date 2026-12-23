// Step 04: sign-in. Better Auth is the server's OAuth "front desk": it signs
// people in, keeps users, sessions, companies and connected AI apps in D1,
// and hands out tokens. The /mcp "door" (src/index.ts) checks those tokens.
//
// createAuth takes env as an argument (instead of importing it) so the
// Better Auth CLI can load this file to generate the D1 schema.
import { betterAuth } from "better-auth";
import { jwt, organization } from "better-auth/plugins";
import { mcp } from "@better-auth/mcp";
import { cimd } from "@better-auth/cimd";
import { fetchClientMetadata } from "./cimd-fetch";

// The only parts of env that auth needs.
export interface AuthEnv {
  AUTH_DB: D1Database;
  BETTER_AUTH_SECRET: string;
  BETTER_AUTH_URL: string;
}

// Where the auth endpoints live, for example /api/auth/sign-in/email.
export const AUTH_BASE_PATH = "/api/auth";

// The roles a person can have inside their company. Better Auth's
// organization plugin also has "owner"; this bootcamp uses member and admin.
export const ROLES = ["member", "admin"] as const;
export type Role = (typeof ROLES)[number];

// The MCP endpoint's own URL: the audience every token must be made for.
export function mcpResourceUrl(env: Pick<AuthEnv, "BETTER_AUTH_URL">): string {
  return `${new URL(env.BETTER_AUTH_URL).origin}/mcp`;
}

// The placeholder in .dev.vars.example. A server running with it (or with
// a short secret) could have its sessions and sign-in steps forged.
const PLACEHOLDER_SECRET = "replace-with-a-long-random-secret";
const MIN_SECRET_LENGTH = 32;

// Refuse to start with a missing, short or copied-placeholder secret, so a
// forgotten secret fails loudly instead of quietly making sign-in unsafe.
export function checkSecret(secret: string | undefined): string {
  if (!secret || secret === PLACEHOLDER_SECRET || secret.length < MIN_SECRET_LENGTH) {
    throw new Error(
      `BETTER_AUTH_SECRET must be a random value of at least ${MIN_SECRET_LENGTH} characters (see .dev.vars.example).`,
    );
  }
  return secret;
}

export function createAuth(env: AuthEnv) {
  // The server's public address, for example
  // https://learn-mcp-step-04.<you>.workers.dev (or http://localhost:5173 in dev).
  const origin = new URL(env.BETTER_AUTH_URL).origin;

  return betterAuth({
    appName: "Stockroom notes (step 04)",
    // baseURL + basePath: where Better Auth's endpoints are. The issuer in
    // every token is built from these.
    baseURL: origin,
    basePath: AUTH_BASE_PATH,
    // Signs cookies, sessions and the oauth_query that travels through the
    // sign-in and consent pages. A Worker secret, never in code (.dev.vars locally).
    secret: checkSecret(env.BETTER_AUTH_SECRET),
    // Cloudflare D1, passed straight in: Better Auth has a built-in D1 dialect.
    // D1 holds auth data only; the notes stay in Workers KV.
    database: env.AUTH_DB,
    // Plan choice: email and password sign-in, built in and needing no other
    // account. 12 characters is a sensible minimum for a client product.
    emailAndPassword: { enabled: true, minPasswordLength: 12 },

    databaseHooks: {
      session: {
        create: {
          // Runs whenever someone signs in (sign-up signs in too). Every user
          // belongs to a company (a tenant): on their FIRST sign-in we create a
          // personal company and make them its admin. Then the new session
          // starts in that company, so the company is known when they approve
          // an AI app (see postLogin below).
          // (A user "create.after" hook would run too late: Better Auth runs it
          // after the sign-up has already created the session.)
          before: async (session, ctx) => {
            if (!ctx) return;
            const db = ctx.context.adapter;
            let membership = await db.findOne<{ organizationId: string }>({
              model: "member",
              where: [{ field: "userId", value: session.userId }],
            });
            if (!membership) {
              const user = await db.findOne<{ name: string }>({
                model: "user",
                where: [{ field: "id", value: session.userId }],
              });
              const now = new Date();
              const org = await db.create<{ id: string }>({
                model: "organization",
                data: {
                  name: `${user?.name || "My"}'s company`,
                  slug: `personal-${session.userId.toLowerCase()}`,
                  createdAt: now,
                },
              });
              await db.create({
                model: "member",
                data: { organizationId: org.id, userId: session.userId, role: "admin", createdAt: now },
              });
              membership = { organizationId: org.id };
            }
            return { data: { ...session, activeOrganizationId: membership.organizationId } };
          },
        },
      },
    },

    plugins: [
      // jwt(): signs access tokens as JWTs and publishes the public keys at
      // /api/auth/jwks, so /mcp can check a token without a database call.
      jwt(),

      // organization(): companies, members and roles (member or admin).
      // People can't create extra companies yet; the personal one is made above.
      organization({ allowUserToCreateOrganization: false, creatorRole: "admin" }),

      // mcp(): the OAuth 2.1 authorization server for MCP (built on Better
      // Auth's oauth-provider, so we don't add oauthProvider() as well).
      mcp({
        // The MCP server this auth server makes tokens for. Every token's
        // audience is this URL, and /mcp refuses tokens made for anything else.
        resource: mcpResourceUrl(env),
        // Our own small HTML pages (src/pages.ts).
        loginPage: "/sign-in",
        consentPage: "/consent",
        // Dynamic Client Registration: kept ONLY as the fallback the
        // 2026-07-28 spec still allows for older clients. Clients that use a
        // Client ID Metadata Document (cimd below) never call it.
        allowDynamicClientRegistration: true,
        allowUnauthenticatedClientRegistration: true,
        // The company goes into the token. After sign-in, the session's
        // active company is tied to the user's approval (the consent), and
        // customAccessTokenClaims copies it into the token as org_id.
        postLogin: {
          page: "/sign-in",
          // Every user has exactly one company in step 04, chosen at sign-in,
          // so there is no company picker to show.
          shouldRedirect: () => false,
          consentReferenceId: ({ session }) => {
            const orgId = session.activeOrganizationId;
            if (typeof orgId !== "string" || orgId === "") {
              throw new Error("This account has no company yet, so it can't connect.");
            }
            return orgId;
          },
        },
        customAccessTokenClaims: ({ referenceId }) => ({ org_id: referenceId ?? null }),
      }),

      // cimd(): Client ID Metadata Documents, the 2026-07-28 spec's preferred
      // way for an AI app to say who it is. Its client_id is a URL (ChatGPT's
      // is https://chatgpt.com/oauth/client.json) that we fetch and check.
      cimd({
        fetchClientMetadataResource: fetchClientMetadata,
        metadataProfile: "mcp-2026-07-28",
      }),
    ],
  });
}

export type Auth = ReturnType<typeof createAuth>;
