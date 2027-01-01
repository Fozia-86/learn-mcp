// The tools about the company itself: its people, its settings, and which companies
// the user belongs to. People and invitations are in D1, written through Better Auth's
// own database adapter. D1 has no row-level security, so the organizationId in each
// query below is the only lock: it always comes from `who`, never from a tool's input.
import { env } from "cloudflare:workers";
import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { ROLES, type Auth } from "./auth";
import { limited } from "./rate-limit";
import { databaseError, READ_ONLY, toolError } from "./sales";
import { readSettings, saveSettings, Settings } from "./settings";
import type { TenantContext } from "./tenant";

const Email = z.email().max(254).describe("The person's email address");
const RoleName = z.enum(ROLES).describe("member can use the sales tools; admin can also manage people and settings");
const INVITATION_DAYS = 7;

const ListMembersInput = z.object({
  limit: z.number().int().min(1).max(100).default(50).describe("How many members to return, 1 to 100. Default 50"),
});
const Member = z.object({
  name: z.string(),
  email: z.string(),
  role: z.string().describe("member or admin"),
  joinedAt: z.string().describe("When they joined the company"),
});
type Member = z.infer<typeof Member>;
const MyCompany = z.object({ name: z.string(), role: z.string(), current: z.boolean().describe("true for the company this connection is for") });
const SettingsOutput = z.object({ settings: Settings });
const SettingsInput = Settings.partial().refine((changes) => Object.values(changes).some((value) => value !== undefined), "Send at least one setting to change.");

// The role check runs on EVERY call, inside the handler. Hiding a tool from a list would
// not stop a client that calls it by name. who.role was read from D1 for this request.
export function adminsOnly(who: TenantContext, tool: string) {
  if (who.role === "admin") return null;
  return toolError(`403 Forbidden: ${tool} is only for company admins, and your role is member. Ask an admin of your company to do it.`);
}

const settingsText = (s: Settings) =>
  `Currency ${s.currency}. The financial year starts in month ${s.fiscalYearStartMonth}. ${s.salesThreshold === null ? "No monthly sales threshold." : `Monthly sales threshold: ${s.salesThreshold}.`}`;

export function registerCompanyTools(server: McpServer, who: TenantContext, auth: Auth): void {
  server.registerTool(
    "list_my_companies",
    {
      title: "List my companies",
      description:
        "List the companies the user belongs to, their role in each, and which one this connection is for. Use this when the user asks which company they are in, or wants to work in another one. This connection always stays in one company: to use another, the user must disconnect this server in the AI app, connect it again and pick the other company. No tool can switch it.",
      inputSchema: z.object({}),
      outputSchema: z.object({ companies: z.array(MyCompany) }),
      annotations: READ_ONLY,
    },
    async () => {
      // Only the caller's own memberships (who.userId, from the token).
      const { results } = await env.AUTH_DB.prepare(
        `select o.id as id, o.name as name, m.role as role
           from member m join organization o on o.id = m.organizationId
          where m.userId = ? order by o.name`,
      )
        .bind(who.userId)
        .all<{ id: string; name: string; role: string }>();
      const companies = results.map(({ id, name, role }) => ({ name, role, current: id === who.orgId }));
      const lines = companies.map((c) => `- ${c.name}: ${c.role}${c.current ? " (this connection)" : ""}`);
      const how = "To work in another company, disconnect this server in your AI app, connect it again and pick that company.";
      return {
        content: [{ type: "text", text: `${lines.join("\n")}\n${companies.length > 1 ? how : "This is your only company."}` }],
        structuredContent: { companies },
      };
    },
  );

  server.registerTool(
    "list_company_members",
    {
      title: "List company members (admins only)",
      description:
        "List the people in the user's company with their name, email, role (member or admin) and when they joined. Only company admins may use this; for members it returns a 403 error. Use this when an admin asks who is in their company or what role someone has.",
      inputSchema: ListMembersInput,
      outputSchema: z.object({ members: z.array(Member) }),
      annotations: READ_ONLY,
    },
    async ({ limit }) => {
      const refused = adminsOnly(who, "list_company_members");
      if (refused) return refused;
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

  server.registerTool(
    "invite_member",
    {
      title: "Invite a person (admins only)",
      description:
        "Invite a person to the user's company by email, as a member or an admin. Only company admins may use this; for members it returns a 403 error. The server sends no email: give the user the link in the answer, so they can send it themselves. The person joins only after they sign in there with that email address and accept.",
      inputSchema: z.object({ email: Email, role: RoleName.default("member") }),
      outputSchema: z.object({ email: z.string(), role: z.string(), acceptAt: z.string(), expiresAt: z.string() }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    },
    limited(who, "invite_member", async (input) => {
      const refused = adminsOnly(who, "invite_member");
      if (refused) return refused;
      const email = input.email.toLowerCase(); // Better Auth stores emails in lower case
      const { adapter } = await auth.$context;
      if (await memberByEmail(email)) return toolError(`${email} is already in your company.`);
      const inThisCompany = [
        { field: "organizationId", value: who.orgId },
        { field: "email", value: email },
        { field: "status", value: "pending" },
      ];
      const open = await adapter.findOne<{ role: string }>({
        model: "invitation",
        where: [...inThisCompany, { field: "expiresAt", operator: "gt", value: new Date() }],
      });
      if (open) return toolError(`${email} already has an open invitation as ${open.role}. To change it, use remove_member first, then invite again.`);
      const now = new Date();
      const expiresAt = new Date(now.getTime() + INVITATION_DAYS * 24 * 60 * 60 * 1000);
      await adapter.create({
        model: "invitation",
        data: { organizationId: who.orgId, email, role: input.role, status: "pending", expiresAt, createdAt: now, inviterId: who.userId },
      });
      const acceptAt = `${new URL(env.BETTER_AUTH_URL).origin}/invitations`;
      return {
        content: [
          {
            type: "text",
            text: `Invited ${email} as ${input.role}. No email was sent. Ask them to open ${acceptAt} within ${INVITATION_DAYS} days, sign in with ${email} and accept.`,
          },
        ],
        structuredContent: { email, role: input.role, acceptAt, expiresAt: expiresAt.toISOString() },
      };
    }),
  );

  server.registerTool(
    "remove_member",
    {
      title: "Remove a person (admins only)",
      description:
        "Remove a person from the user's company by email, and cancel any open invitation for that email. Only company admins may use this; for members it returns a 403 error. The person loses access on their next call. Their account and other companies are not touched. Check the exact email with list_company_members, and ask the user to confirm before you call this.",
      inputSchema: z.object({ email: Email }),
      outputSchema: z.object({ email: z.string(), removed: z.boolean(), invitationsCancelled: z.number() }),
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
    },
    limited(who, "remove_member", async (input) => {
      const refused = adminsOnly(who, "remove_member");
      if (refused) return refused;
      const email = input.email.toLowerCase();
      const { adapter } = await auth.$context;
      const person = await memberByEmail(email);
      // This also means a company can't lose its last admin: the caller always stays.
      if (person?.userId === who.userId) return toolError("You can't remove yourself. Ask another admin of your company to do it.");
      const invitationsCancelled = await adapter.updateMany({
        model: "invitation",
        where: [
          { field: "organizationId", value: who.orgId },
          { field: "email", value: email },
          { field: "status", value: "pending" },
        ],
        update: { status: "canceled" },
      });
      // The same answer whether the email is unknown or belongs to another company.
      if (!person && invitationsCancelled === 0) return toolError(`Nobody in your company has the email ${email}. Check it with list_company_members.`);
      if (person) {
        // This row is the staff list that resolveTenant reads on every request, so their
        // tokens stop working at the next call. No token has to be found or cancelled.
        await adapter.deleteMany({
          model: "member",
          where: [
            { field: "organizationId", value: who.orgId },
            { field: "userId", value: person.userId },
          ],
        });
      }
      return {
        content: [{ type: "text", text: person ? `Removed ${email}. They lose access on their next call.` : `Cancelled the invitation for ${email}.` }],
        structuredContent: { email, removed: person !== null, invitationsCancelled },
      };
    }),
  );

  server.registerTool(
    "get_company_settings",
    {
      title: "Get company settings",
      description:
        "Show the settings of the user's company: currency, the month its financial year starts, and its monthly sales threshold (a month below it counts as weak). Use this when the user asks about the settings or about 'this financial year'. Everyone in the company may read them.",
      inputSchema: z.object({}),
      outputSchema: SettingsOutput,
      annotations: READ_ONLY,
    },
    async () => {
      try {
        const settings = await readSettings(who);
        return { content: [{ type: "text", text: settingsText(settings) }], structuredContent: { settings } };
      } catch (error) {
        return databaseError("get_company_settings", who, error);
      }
    },
  );

  server.registerTool(
    "update_company_settings",
    {
      title: "Change company settings (admins only)",
      description:
        "Change the settings of the user's company for everyone in it. Send only the settings to change; the others stay. Only company admins may use this; for members it returns a 403 error. Changing the currency converts no amounts: the sales tools still answer in Pakistani rupees. A change can take about a minute to show everywhere.",
      inputSchema: SettingsInput,
      outputSchema: SettingsOutput,
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    limited(who, "update_company_settings", async (changes) => {
      const refused = adminsOnly(who, "update_company_settings");
      if (refused) return refused;
      try {
        const settings = await saveSettings(who, changes);
        return { content: [{ type: "text", text: `Saved. ${settingsText(settings)}` }], structuredContent: { settings } };
      } catch (error) {
        return databaseError("update_company_settings", who, error);
      }
    }),
  );

  // A person of THIS company, or null: someone from another company is "nobody" here.
  function memberByEmail(email: string): Promise<{ userId: string } | null> {
    return env.AUTH_DB.prepare("select m.userId as userId from member m join user u on u.id = m.userId where m.organizationId = ? and u.email = ?")
      .bind(who.orgId, email)
      .first<{ userId: string }>();
  }
}
