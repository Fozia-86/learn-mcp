-- Three anomalies in staging.flat_sales. Run ONE numbered block at a time in the
-- Neon SQL Editor, on the step-05-dev branch. Nothing here is kept: the blocks
-- that change data end with ROLLBACK, which undoes everything since BEGIN.

-- 1. UPDATE anomaly: one customer, two cities. Ahmed Traders moved to Multan in
--    September, but not every row was changed.
SELECT customer_name, customer_city, COUNT(*) AS sheet_rows, MAX(order_date) AS last_seen
  FROM staging.flat_sales
 WHERE customer_name = 'Ahmed Traders'
 GROUP BY customer_name, customer_city;

-- 2. INSERT anomaly: a new product that nobody has bought yet has no place to go.
--    This is meant to FAIL: every row needs an order and a customer.
INSERT INTO staging.flat_sales (org_id, product_name, category, price, quantity)
VALUES ('org_demo', 'Orange Juice 1L', 'Drinks', '350', '0');

-- 3. DELETE anomaly: Rabia Cafe has one order. Cancel it, and the customer's
--    email and city, and the price of Honey 500g, are gone too.
BEGIN;
DELETE FROM staging.flat_sales WHERE order_id = 1055;
SELECT COUNT(*) FILTER (WHERE customer_name = 'Rabia Cafe') AS rabia_rows,
       COUNT(*) FILTER (WHERE product_name = 'Honey 500g')  AS honey_rows
  FROM staging.flat_sales;
ROLLBACK;
