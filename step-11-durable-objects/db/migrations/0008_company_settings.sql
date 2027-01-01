-- Migration 0008: one row of settings per company. It lives with the company's sales,
-- so a dedicated company's settings are in its own database. No row means the defaults.
CREATE TABLE company_settings (
  org_id                  text PRIMARY KEY,
  currency                text     NOT NULL DEFAULT 'PKR' CHECK (currency ~ '^[A-Z]{3}$'),
  fiscal_year_start_month smallint NOT NULL DEFAULT 7     CHECK (fiscal_year_start_month BETWEEN 1 AND 12),
  sales_threshold         integer  CHECK (sales_threshold >= 0) -- NULL: no threshold set
);

-- The same lock as every other table (0006).
CREATE POLICY one_company ON company_settings
  USING      (org_id = current_setting('app.tenant_id', true))
  WITH CHECK (org_id = current_setting('app.tenant_id', true));
ALTER TABLE company_settings ENABLE ROW LEVEL SECURITY, FORCE ROW LEVEL SECURITY;

-- No DELETE: nothing in the server needs it.
GRANT SELECT, INSERT, UPDATE ON company_settings TO sales_connector;
REVOKE TRUNCATE ON company_settings FROM PUBLIC, sales_connector, CURRENT_USER;
