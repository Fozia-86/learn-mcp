// Sign-in. Better Auth is the server's OAuth "front desk": it signs
// people in, keeps users, sessions, companies and connected AI apps in D1,
// and hands out tokens. The /mcp "door" (src/index.ts) checks those tokens.
//
// createAuth takes env as an argument (instead of importing it) so the
// Better Auth CLI can load this file to generate the D1 schema.
import { betterAuth } from "better-auth";
import { jwt, organization } from "better-auth/plugins";
import { mcp } from "@better-auth/mcp";
import { cimd } from "@better-auth/cimd";
import { sso } from "@better-auth/sso";
import { APIError, createAuthMiddleware } from "better-auth/api";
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
  // https://learn-mcp-step-09.<you>.workers.dev (or http://localhost:5173 in dev).
  const origin = new URL(env.BETTER_AUTH_URL).origin;

  return betterAuth({
    appName: "Stockroom sales (step 09)",
    // baseURL + basePath: where Better Auth's endpoints are. The issuer in
    // every token is built from these.
    baseURL: origin,
    basePath: AUTH_BASE_PATH,
    // Signs cookies, sessions and the oauth_query that travels through the
    // sign-in and consent pages. A Worker secret, never in code (.dev.vars locally).
    secret: checkSecret(env.BETTER_AUTH_SECRET),
    // Cloudflare D1, passed straight in: Better Auth has a built-in D1 dialect.
    // D1 holds auth data only; the sales data is in Neon.
    database: env.AUTH_DB,
    // Plan choice: email and password sign-in, built in and needing no other
    // account. 12 characters is a sensible minimum for a client product.
    emailAndPassword: { enabled: true, minPasswordLength: 12 },

    // Only a company's admin may link an identity provider, and only to
    // their own company. The SSO plugin already checks "admin of that
    // company" when organizationId is given, but it also accepts a provider
    // with no company at all, which would let any signed-in user claim an
    // email domain. So we refuse that case here.
    hooks: {
      before: createAuthMiddleware(async (ctx) => {
        if (ctx.path === "/sso/register" && !ctx.body?.organizationId) {
          throw new APIError("FORBIDDEN", {
            message: "An identity provider must be linked to your company (organizationId), and only its admin can do that.",
          });
        }
      }),
    },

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

            // 1. Signed in through a company's identity provider (SSO)? Then
            // the session starts in THAT company. The provider row says which
            // company it belongs to. The person joins as a "member": our own
            // member table decides roles, never the identity provider.
            // (The SSO plugin would also add them, but only after the session
            // exists, which is too late to pick the session's company.)
            const ssoOrgId = await ssoCompanyOf(db, session.userId);
            if (ssoOrgId) {
              const existing = await db.findOne({
                model: "member",
                where: [
                  { field: "userId", value: session.userId },
                  { field: "organizationId", value: ssoOrgId },
                ],
              });
              if (!existing) {
                await db.create({
                  model: "member",
                  data: { organizationId: ssoOrgId, userId: session.userId, role: "member", createdAt: new Date() },
                });
              }
              return { data: { ...session, activeOrganizationId: ssoOrgId } };
            }

            // 2. Signed in with email and password.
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
      organization({
        allowUserToCreateOrganization: false,
        creatorRole: "admin",
        // Only the owner of the invited address may accept. An unverified email proves
        // nothing: anyone can type someone else's address when they sign up.
        requireEmailVerificationOnInvitation: true,
        organizationHooks: {
          // They may have joined another way since (company sign-in). A second row would
          // give one person two roles in one company.
          beforeAcceptInvitation: async ({ invitation, user }) => {
            if ((await companiesOf(env.AUTH_DB, user.id)).includes(invitation.organizationId)) {
              throw new APIError("BAD_REQUEST", { message: "You are already in this company." });
            }
          },
        },
      }),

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
          page: "/select-company",
          // Show the company picker to anyone in more than one company, or whose
          // session still points at a company that removed them. isContinuation is
          // true when they come back FROM the picker: asking again then would send
          // them round in a loop.
          shouldRedirect: async ({ user, session, isContinuation }) => {
            if (isContinuation) return false;
            const companies = await companiesOf(env.AUTH_DB, user.id);
            return companies.length > 1 || !companies.includes(String(session.activeOrganizationId));
          },
          // The company this approval, and every token made from it, is for. Checked
          // again here, because the picker is only a page in the person's browser.
          consentReferenceId: async ({ user, session }) => {
            const orgId = session.activeOrganizationId;
            if (typeof orgId !== "string" || !(await companiesOf(env.AUTH_DB, user.id)).includes(orgId)) {
              throw new APIError("FORBIDDEN", { message: "Pick a company you belong to before you connect." });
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

      // sso(): "sign in with your company". A company admin links their
      // identity provider (OIDC, such as Microsoft Entra ID or Okta; SAML
      // works too) to their company, for their email domain. Their staff then
      // sign in with their company account on our sign-in page, and the
      // connector's OAuth flow carries on as before: our own consent page, and
      // a token WE make for /mcp. SSO only answers "who is this?".
      sso({
        // Staff who sign in through a company's provider join that company
        // as members. (Our session hook above adds them first.)
        organizationProvisioning: { defaultRole: "member" },
        // One provider per admin is enough for this step.
        providersLimit: 1,
        // Domain verification (a DNS TXT record proving the company owns the
        // email domain) is off because test tenants such as
        // <name>.onmicrosoft.com can't add DNS records. Turn it on for a real
        // client, so one company can't claim another company's domain.
        domainVerification: { enabled: false },
      }),
    ],
  });
}

export type Auth = ReturnType<typeof createAuth>;

// The companies this user belongs to right now.
async function companiesOf(db: D1Database, userId: string): Promise<string[]> {
  const { results } = await db
    .prepare("select organizationId from member where userId = ?")
    .bind(userId)
    .all<{ organizationId: string }>();
  return results.map((row) => row.organizationId);
}

// The company linked to the identity provider this user signs in through,
// or null if they don't use SSO. Reads Better Auth's account rows (one per
// sign-in method) and the SSO plugin's ssoProvider table.
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- Better Auth's adapter type is internal
async function ssoCompanyOf(db: any, userId: string): Promise<string | null> {
  const accounts: { providerId: string }[] = await db.findMany({
    model: "account",
    where: [{ field: "userId", value: userId }],
  });
  const providerIds = accounts.map((a) => a.providerId).filter((id) => id !== "credential");
  if (providerIds.length === 0) return null;
  const providers: { organizationId?: string | null }[] = await db.findMany({
    model: "ssoProvider",
    where: [{ field: "providerId", value: providerIds, operator: "in" }],
  });
  return providers.find((p) => p.organizationId)?.organizationId ?? null;
}
