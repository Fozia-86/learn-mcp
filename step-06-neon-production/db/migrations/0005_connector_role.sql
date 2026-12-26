-- Migration 0005: the connector role, the only role the deployed Worker uses.
-- Think of a shop: the owner role (this file runs as it) may rebuild the shop,
-- the cashier (sales_connector) may only serve customers.

-- Made here in SQL, not in the Neon console: a role made in the console joins
-- neon_superuser and gets BYPASSRLS, which skips every row-level security policy.
-- NOLOGIN: nobody can sign in as it yet. scripts/connector-password.ts gives it a
-- password and LOGIN, because this file is on GitHub and must never hold one.
DO $$
BEGIN
  -- A role belongs to the whole Neon branch, not to one database, so a branch
  -- copied from another (each test run makes one) may have it already.
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'sales_connector') THEN
    CREATE ROLE sales_connector NOLOGIN NOBYPASSRLS NOCREATEDB NOCREATEROLE;
  END IF;
END
$$;

-- A new role can do nothing in our schemas. We add only what the server needs.
-- USAGE lets it look inside a schema; it doesn't let it create anything there.
GRANT USAGE ON SCHEMA public, staging TO sales_connector;

-- Read and write business rows. Not granted, on purpose: TRUNCATE (it empties a
-- whole table and row-level security doesn't apply to it). Only a table's owner
-- can ALTER or DROP it, so the connector can't.
GRANT SELECT, INSERT, UPDATE, DELETE
   ON customers, categories, products, orders, order_items
   TO sales_connector;

-- The old spreadsheet is only read, by compare_designs.
GRANT SELECT ON staging.flat_sales TO sales_connector;
