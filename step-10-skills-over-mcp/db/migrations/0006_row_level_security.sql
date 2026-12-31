-- Migration 0006: row-level security. Each row gets a lock, and only the company
-- it belongs to has the key. Like a hotel: the wrong key opens nothing, even when
-- the guest (our code) walks to the wrong door by mistake.

-- The key is app.tenant_id, a value our code sets for one transaction.
--   USING       which rows a query may see, change or delete
--   WITH CHECK  which rows it may write
--   true        in current_setting(): "never set" gives NULL instead of an error.
--               NULL equals no company, so a query with no company sees no rows.
-- There is no "TO role", so the policy is for every role, the owner included.
CREATE POLICY one_company ON customers
  USING      (org_id = current_setting('app.tenant_id', true))
  WITH CHECK (org_id = current_setting('app.tenant_id', true));
CREATE POLICY one_company ON categories
  USING      (org_id = current_setting('app.tenant_id', true))
  WITH CHECK (org_id = current_setting('app.tenant_id', true));
CREATE POLICY one_company ON products
  USING      (org_id = current_setting('app.tenant_id', true))
  WITH CHECK (org_id = current_setting('app.tenant_id', true));
CREATE POLICY one_company ON orders
  USING      (org_id = current_setting('app.tenant_id', true))
  WITH CHECK (org_id = current_setting('app.tenant_id', true));
CREATE POLICY one_company ON order_items
  USING      (org_id = current_setting('app.tenant_id', true))
  WITH CHECK (org_id = current_setting('app.tenant_id', true));

-- The staging tables hold the same companies' sales, so they get the same lock.
CREATE POLICY one_company ON staging.flat_sales
  USING      (org_id = current_setting('app.tenant_id', true))
  WITH CHECK (org_id = current_setting('app.tenant_id', true));
CREATE POLICY one_company ON staging.sales_1nf
  USING      (org_id = current_setting('app.tenant_id', true))
  WITH CHECK (org_id = current_setting('app.tenant_id', true));
CREATE POLICY one_company ON staging.orders_2nf
  USING      (org_id = current_setting('app.tenant_id', true))
  WITH CHECK (org_id = current_setting('app.tenant_id', true));
CREATE POLICY one_company ON staging.products_2nf
  USING      (org_id = current_setting('app.tenant_id', true))
  WITH CHECK (org_id = current_setting('app.tenant_id', true));
CREATE POLICY one_company ON staging.order_items_2nf
  USING      (org_id = current_setting('app.tenant_id', true))
  WITH CHECK (org_id = current_setting('app.tenant_id', true));

-- A policy does nothing until its table is switched on. ENABLE turns the lock on
-- for ordinary roles. FORCE turns it on for the table's owner too.
ALTER TABLE customers               ENABLE ROW LEVEL SECURITY, FORCE ROW LEVEL SECURITY;
ALTER TABLE categories              ENABLE ROW LEVEL SECURITY, FORCE ROW LEVEL SECURITY;
ALTER TABLE products                ENABLE ROW LEVEL SECURITY, FORCE ROW LEVEL SECURITY;
ALTER TABLE orders                  ENABLE ROW LEVEL SECURITY, FORCE ROW LEVEL SECURITY;
ALTER TABLE order_items             ENABLE ROW LEVEL SECURITY, FORCE ROW LEVEL SECURITY;
ALTER TABLE staging.flat_sales      ENABLE ROW LEVEL SECURITY, FORCE ROW LEVEL SECURITY;
ALTER TABLE staging.sales_1nf       ENABLE ROW LEVEL SECURITY, FORCE ROW LEVEL SECURITY;
ALTER TABLE staging.orders_2nf      ENABLE ROW LEVEL SECURITY, FORCE ROW LEVEL SECURITY;
ALTER TABLE staging.products_2nf    ENABLE ROW LEVEL SECURITY, FORCE ROW LEVEL SECURITY;
ALTER TABLE staging.order_items_2nf ENABLE ROW LEVEL SECURITY, FORCE ROW LEVEL SECURITY;

-- TRUNCATE empties a whole table and row-level security doesn't stop it, so
-- nobody keeps that right: not the connector, and not the owner (who runs this).
REVOKE TRUNCATE ON ALL TABLES IN SCHEMA public, staging FROM PUBLIC, sales_connector, CURRENT_USER;
