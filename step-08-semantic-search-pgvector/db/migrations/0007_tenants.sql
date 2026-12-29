-- Migration 0007: which database holds each company's sales. Like a receptionist's
-- register: most guests are in the main building, a few have a building of their own.
-- The router (src/router.ts) reads it, in the shared database only. A dedicated
-- database gets this table too, because every database runs the same files, but there
-- it stays empty.

CREATE TABLE tenants (
  org_id   text PRIMARY KEY,
  tier     text NOT NULL CHECK (tier IN ('shared', 'dedicated')),
  -- The NAME of a Hyperdrive binding in cloudflare.config.ts, such as
  -- HYPERDRIVE_MEGA_MART. Never a connection string: that would put a password here.
  database_binding text,
  -- A dedicated company must name a binding, and it can't be the shared one (HYPERDRIVE).
  CONSTRAINT binding_fits_tier CHECK (
    (tier = 'shared' AND database_binding IS NULL)
    OR (tier = 'dedicated' AND database_binding IS NOT NULL AND database_binding ~ '^HYPERDRIVE_[A-Z0-9_]+$')
  )
);

-- The same lock as every other table (0006): a company can look up only itself.
CREATE POLICY one_company ON tenants
  USING      (org_id = current_setting('app.tenant_id', true))
  WITH CHECK (org_id = current_setting('app.tenant_id', true));
ALTER TABLE tenants ENABLE ROW LEVEL SECURITY, FORCE ROW LEVEL SECURITY;

-- The server only reads the register. Moving a company to another database is the
-- owner's job (npm run db:tenant), never something a tool call can do.
GRANT SELECT ON tenants TO sales_connector;
REVOKE TRUNCATE ON tenants FROM PUBLIC, sales_connector, CURRENT_USER;
