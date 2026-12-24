-- Migration 0003: second normal form (2NF). Every column needs the WHOLE key.
-- In sales_1nf the key is order + product (inside one company), but:
--   the date and the customer need only the order   -> they move to orders_2nf
--   the category and the price need only the product -> they move to products_2nf
--   the quantity needs both                          -> it stays, in order_items_2nf

-- Tables that others point at come first.
CREATE TABLE staging.orders_2nf (
  org_id         text NOT NULL,
  order_id       integer NOT NULL,
  order_date     date NOT NULL,
  customer_name  text NOT NULL,
  customer_email text NOT NULL,
  customer_city  text NOT NULL,
  PRIMARY KEY (org_id, order_id)
);

CREATE TABLE staging.products_2nf (
  org_id       text NOT NULL,
  product_name text NOT NULL,
  category     text NOT NULL,
  price        integer NOT NULL CHECK (price > 0),        -- today's price
  PRIMARY KEY (org_id, product_name)
);

CREATE TABLE staging.order_items_2nf (
  org_id       text NOT NULL,
  order_id     integer NOT NULL,
  product_name text NOT NULL,
  quantity     integer NOT NULL CHECK (quantity > 0),
  unit_price   integer NOT NULL CHECK (unit_price > 0),   -- the price on the day of the sale
  PRIMARY KEY (org_id, order_id, product_name),
  FOREIGN KEY (org_id, order_id)     REFERENCES staging.orders_2nf (org_id, order_id),
  FOREIGN KEY (org_id, product_name) REFERENCES staging.products_2nf (org_id, product_name)
);

-- DISTINCT drops repeated rows: an order with 3 products had its date and
-- customer written 3 times, and needs them once.
INSERT INTO staging.orders_2nf
SELECT DISTINCT org_id, order_id, order_date, customer_name, customer_email, customer_city
  FROM staging.sales_1nf;

-- A product's price can change during the year. DISTINCT ON keeps one row per
-- product, the first in the ORDER BY: the newest sale, so the newest price.
INSERT INTO staging.products_2nf
SELECT DISTINCT ON (org_id, product_name) org_id, product_name, category, price
  FROM staging.sales_1nf
 ORDER BY org_id, product_name, order_date DESC, order_id DESC;

-- Every line keeps the price it was really sold at.
INSERT INTO staging.order_items_2nf
SELECT org_id, order_id, product_name, quantity, price
  FROM staging.sales_1nf;
