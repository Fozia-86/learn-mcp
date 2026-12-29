// A company's settings: kept in Neon (the diary), with a copy in Workers KV (the slip
// on the desk) so that reading them doesn't need the database every time.
import { env } from "cloudflare:workers";
import { z } from "zod";
import { forTenant, tenantKey, type TenantContext } from "./tenant";

export const Settings = z.object({
  currency: z.enum(["PKR", "USD", "EUR", "GBP", "AED", "SAR"]).describe("The currency the company reports in. Changing it converts no amounts"),
  fiscalYearStartMonth: z.number().int().min(1).max(12).describe("The month the company's financial year starts: 1 is January, 7 is July"),
  salesThreshold: z
    .number()
    .int()
    .min(0)
    .max(2_000_000_000)
    .nullable()
    .describe("Monthly sales below this amount count as a weak month. null means no threshold"),
});
export type Settings = z.infer<typeof Settings>;

const DEFAULTS: Settings = { currency: "PKR", fiscalYearStartMonth: 7, salesThreshold: null };
const COLUMNS = `currency, fiscal_year_start_month AS "fiscalYearStartMonth", sales_threshold AS "salesThreshold"`;

// KV has no row-level security: the company in the key is the only thing that keeps
// two companies' copies apart. So the key always comes from tenantKey().
const cacheKey = (who: TenantContext) => tenantKey(who, "settings");
// A copy lives 5 minutes at most. KV can show an old copy for about a minute after a
// change, and a slow reader can put an old one back: this is what ends both.
const CACHE_SECONDS = 300;

export async function readSettings(who: TenantContext): Promise<Settings> {
  // A broken or missing copy is not a problem: Neon has the real one.
  const copy = Settings.safeParse(await env.SETTINGS_CACHE.get(cacheKey(who), "json").catch(() => null));
  if (copy.success) return copy.data;

  const { rows } = await forTenant(who, (db) => db.query(`SELECT ${COLUMNS} FROM company_settings WHERE org_id = $1`, [who.orgId]), {
    readOnly: true,
  });
  const settings = rows[0] ? Settings.parse(rows[0]) : DEFAULTS;
  await env.SETTINGS_CACHE.put(cacheKey(who), JSON.stringify(settings), { expirationTtl: CACHE_SECONDS }).catch(() => {});
  return settings;
}

// Change only the settings that were sent, and keep the others.
export async function saveSettings(who: TenantContext, changes: Partial<Settings>): Promise<Settings> {
  const { rows } = await forTenant(who, (db) =>
    db.query(
      `INSERT INTO company_settings (org_id, currency, fiscal_year_start_month, sales_threshold)
       VALUES ($1, COALESCE($2, '${DEFAULTS.currency}'), COALESCE($3::smallint, ${DEFAULTS.fiscalYearStartMonth}), $4)
       ON CONFLICT (org_id) DO UPDATE
          SET currency                = COALESCE($2, company_settings.currency),
              fiscal_year_start_month = COALESCE($3::smallint, company_settings.fiscal_year_start_month),
              -- null is a real value here ("no threshold"), so $5 says whether it was sent
              sales_threshold         = CASE WHEN $5 THEN $4 ELSE company_settings.sales_threshold END
       RETURNING ${COLUMNS}`,
      [who.orgId, changes.currency ?? null, changes.fiscalYearStartMonth ?? null, changes.salesThreshold ?? null, changes.salesThreshold !== undefined],
    ),
  );
  // Neon first, then the copy: the other order could cache the old values again. If this
  // fails, the change is still saved, and the old copy ends by itself.
  await env.SETTINGS_CACHE.delete(cacheKey(who)).catch(() => console.error(`Clearing the settings copy failed for org:${who.orgId}`));
  return Settings.parse(rows[0]);
}
