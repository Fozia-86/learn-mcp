-- Migration 0011: one playbook per company. src/skills.ts turns this row into the
-- company-playbook skill. It lives with the company's sales, so a dedicated company's
-- playbook is in its own database. No row means the company has no playbook skill.
CREATE TABLE company_playbook (
  org_id         text PRIMARY KEY,
  monthly_target integer CHECK (monthly_target >= 0), -- NULL: no target set
  -- Lists that are always read and written whole. src/playbook.ts checks what is inside.
  -- The size limits here are a second lock: a skill is read into the model's context.
  product_terms  jsonb NOT NULL DEFAULT '[]' CHECK (jsonb_typeof(product_terms) = 'array' AND length(product_terms::text) <= 7000),
  sign_off_steps jsonb NOT NULL DEFAULT '[]' CHECK (jsonb_typeof(sign_off_steps) = 'array' AND length(sign_off_steps::text) <= 4000)
);

-- The same lock as every other table (0006).
CREATE POLICY one_company ON company_playbook
  USING      (org_id = current_setting('app.tenant_id', true))
  WITH CHECK (org_id = current_setting('app.tenant_id', true));
ALTER TABLE company_playbook ENABLE ROW LEVEL SECURITY, FORCE ROW LEVEL SECURITY;

-- No DELETE: nothing in the server needs it.
GRANT SELECT, INSERT, UPDATE ON company_playbook TO sales_connector;
REVOKE TRUNCATE ON company_playbook FROM PUBLIC, sales_connector, CURRENT_USER;
