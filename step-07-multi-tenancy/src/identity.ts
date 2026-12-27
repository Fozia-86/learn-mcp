// Who is calling: the signed-in user, their company and their role.
// Built once per request in src/index.ts, after the token is verified, and
// handed to the tools. Tools never take a user or company from their arguments.
import type { AuthInfo } from "@modelcontextprotocol/server";
import { ROLES, type Role } from "./auth";

export interface Identity {
  userId: string; // the token's subject (sub), from the sign-in
  orgId: string; // the company chosen when the AI app connected (org_id in the token)
  role: Role; // looked up in D1 on EVERY request, so a removal or demotion counts at once
}

// The current role of this user in this company, or null if they are no
// longer a member. Read from Better Auth's member table, never from the token,
// because the token was made before any change an admin has made since.
export async function lookupRole(db: D1Database, userId: string, orgId: string): Promise<Role | null> {
  const row = await db
    .prepare("select role from member where userId = ? and organizationId = ?")
    .bind(userId, orgId)
    .first<{ role: string }>();
  if (!row) return null;
  // Better Auth also knows "owner"; we treat any role we don't know as member.
  return (ROLES as readonly string[]).includes(row.role) ? (row.role as Role) : "member";
}

// Read the identity that src/index.ts attached to this request.
export function identityFrom(authInfo: AuthInfo | undefined): Identity {
  const extra = authInfo?.extra as Partial<Identity> | undefined;
  if (!extra?.userId || !extra.orgId || !extra.role) {
    // Only reachable if /mcp were served without the token check.
    throw new Error("No verified identity on this request");
  }
  return { userId: extra.userId, orgId: extra.orgId, role: extra.role };
}
