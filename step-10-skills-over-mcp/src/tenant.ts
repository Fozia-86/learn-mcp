// The tenant module: who is calling, for which company, and the only way to that
// company's data. Everything that needs "which company?" asks this file.
//
//   resolveTenant    once per request, at the door (src/index.ts)
//   tenantFrom       reads the result in the server factory; every tool gets it
//   forTenant        one tool call, one transaction, one company, in Neon
//   tenantKey, tenantObjectName, tenantEnvelope   names and slips for other stores
//
// No function here takes a company from a tool's input. It comes only from the token.
import type { AuthInfo } from "@modelcontextprotocol/server";
import type { Client } from "pg";
import { ROLES, type Role } from "./auth";
import { companyTransaction, withDb } from "./db";
import { connectionString, findPlacement, type Placement } from "./router";

// Placement adds tier and database: where this company's sales are. Only forTenant
// below uses them; no tool looks at them.
export interface TenantContext extends Placement {
  orgId: string; // the company picked when the AI app connected (org_id in the token)
  userId: string; // the token's subject (sub), from the sign-in
  role: Role; // what they may do there: read from D1 on EVERY request
}

// ---------- Once per request ----------

// Turn a verified token's claims into a context, or null if this user is not a member
// of that company (any more). The token says who and which company. It does not say
// the role, because an admin may have changed it since the token was made.
export async function resolveTenant(db: D1Database, userId: string, orgId: string): Promise<TenantContext | null> {
  const row = await db
    .prepare("select role from member where userId = ? and organizationId = ?")
    .bind(userId, orgId)
    .first<{ role: string }>();
  if (!row) return null;
  // A role we don't know gets the least access: member.
  const role = (ROLES as readonly string[]).includes(row.role) ? (row.role as Role) : "member";
  return { orgId, userId, role, ...(await findPlacement(orgId)) };
}

// Read the context that src/index.ts attached to this request.
export function tenantFrom(authInfo: AuthInfo | undefined): TenantContext {
  const tenant = authInfo?.extra?.tenant as TenantContext | undefined;
  // Only reachable if /mcp were served without the token check.
  if (!tenant?.orgId || !tenant.userId) throw new Error("No verified company on this request");
  return tenant;
}

// ---------- The company's data in Neon ----------

// The only way a tool reaches Neon. Tools never open a connection, choose a company or
// know which database answers. Both kinds of database get the company set the same way.
// readOnly: Postgres itself refuses any INSERT, UPDATE or DELETE inside.
export function forTenant<T>(
  who: Pick<TenantContext, "orgId" | "database">,
  work: (db: Client) => Promise<T>,
  options: { readOnly?: boolean } = {},
): Promise<T> {
  return withDb(
    connectionString(who.database),
    (db) => companyTransaction(db, who.orgId, () => work(db), options),
    `org:${who.orgId} on ${who.database}`,
  );
}

// ---------- Names in other stores ----------

// KV and Durable Objects have no row-level security, so the company goes into the name.
// Encoding each part keeps ":" as our separator only: ("a:b") and ("a", "b") differ.
function scopedName(parts: string[]): string {
  if (parts.some((part) => !part)) throw new Error("A tenant name can't have an empty part.");
  return parts.map(encodeURIComponent).join(":");
}

// A KV key: tenantKey(who, "settings") is "org:<orgId>:settings".
export function tenantKey(who: Pick<TenantContext, "orgId">, ...parts: string[]): string {
  // With no part, the key would be the company itself, which names nothing.
  if (parts.length === 0) throw new Error("Say what the key is for, such as tenantKey(who, \"settings\").");
  return scopedName(["org", who.orgId, ...parts]);
}

// A Durable Object's name, one object per user per company: "org:<orgId>:user:<userId>".
export function tenantObjectName(who: Pick<TenantContext, "orgId" | "userId">): string {
  return scopedName(["org", who.orgId, "user", who.userId]);
}

// ---------- Work that runs later ----------

// The slip that travels with a queue message, Workflow, task or event (steps 12 to 15).
// It has no role on purpose: by the time the work runs, the role may have changed, so
// the handler calls resolveTenant again before it touches any data.
export interface TenantEnvelope {
  orgId: string;
  userId: string;
  requestId: string; // finds the request that started the work in the logs
}

export function tenantEnvelope(
  who: Pick<TenantContext, "orgId" | "userId">,
  requestId: string = crypto.randomUUID(),
): TenantEnvelope {
  return { orgId: who.orgId, userId: who.userId, requestId };
}
